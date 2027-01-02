// Agent orchestrator Worker — autonomous agent team for this repo.
//
// Natural-language intake (Burmese/free text) -> structured issue ->
// plan -> trusted approval bound to exact issue content -> implement
// (max 6 files, deterministic policy/secret/size checks) -> Reviewer
// -> draft PR -> QA (CI checks + commit statuses) with self-heal.
// No auto-merge: Abigail reviews and merges.
//
// Safety switches, checked before any work happens:
// - AGENTS_ENABLED var must be "true" (dashboard var, keep_vars)
// - agent_config.agents_enabled in Supabase must be true (kill switch)
// - effective mode: Worker AGENT_MODE and Supabase agent_mode must
//   agree to implement; a mismatch downgrades to dry_run
// - daily Gemini cap, reserved atomically before every HTTP attempt
// - one expensive outcome per tick; cheap outcomes never block the
//   queue; atomic CAS task lock so overlapping ticks cannot double-run

import type { Env, ExecutionContext, ScheduledController } from "./types.ts";
import {
  PLAN_COMMENT_MARKER, PR_COMMENT_MARKER, QA_COMMENT_MARKER,
  branchNameForIssue, hasLabel, validateFileEdits, applyFileEdits, retryFeedback, retryCapReached, stateAfterFailure, RETRY_CAP_MARKER,
  configNumber,
  containsSecret,
  isConfigEnabled,
  isTrustedAuthor,
  parseTargetFiles,
  shouldRetryTask, shouldSelfHeal, sortByPriority, REVIEW_COMMENT_MARKER, decideImplementAction, decideQaAction,
  validateTargetFiles, needsIntake, buildStructuredIssueBody, sanitizeConvertedTask, formatQaFeedback,
  buildIntakeConfirmation, buildLearnConfirmation, selectRelevantLessons, formatExactLesson, formatQaLesson, resolveEffectiveMode, validateConvertedFiles, withPreferredTestFile,
  approvalIsCurrent, approvalIsStale, approvalStaleMarker, issueContentHash, isExpensiveSummary, MAX_ISSUES_SCANNED_PER_TICK, baseStaleFiles,
  redactSecrets, qaResultMarker, prMarker, retryCapMarker, intakeBackoffMs, intakeRetryDue,
  splitTargetFiles, structuredFileProblems, constantTimeEqual, rateLimitExceeded,
  type ConvertedTask,
} from "./policy.ts";
import {
  createDraftPr, createIssueComment, ensureBranch, findOpenPr, getFileContent,
  issueHasCommentContaining, issueApprovalInfo, issueLastEditedAt, issueLearnCommands, listReadyIssues, prCheckSummary, putFileOnBranch, listRepoFiles, createIssue, updateIssue,
  getMainHeadSha, getBranchHeadSha, branchBehindBy, deleteBranch, FileTooLargeError,
  type GitHubIssue,
} from "./github.ts";
import { convertNaturalTask, implementIssue, planIssue, RawOutputError, rawOutputOf, reviewImplementation, type QuotaGuard } from "./gemini.ts";
import {
  reserveGeminiRequest,
  QuotaExhaustedError,
  findTask,
  geminiRequestsToday,
  getConfigValue,
  insertEvent,
  insertRun,
  allLessons,
  taskStateCounts,
  upsertTask,
  claimTask,
  releaseLock,
  deleteOldHeartbeats, deleteOldEvents,
} from "./supabase.ts";

interface RunSummary {
  status: string;
  detail?: string;
  issue?: number;
  /** Gemini-burning outcome: ends this tick's scan (see isExpensiveSummary). */
  expensive?: boolean;
}

class BaseStaleError extends Error {
  staleFiles: string[];
  constructor(staleFiles: string[]) {
    super(`main changed under reviewed files: ${staleFiles.join(", ")}; re-implement on the new base instead of reverting newer main`);
    this.staleFiles = staleFiles;
  }
}


/** Task-relevant lessons only; logs the selection (scores) as an event. */
async function relevantLessons(env: Env, taskId: string | null, issue: GitHubIssue, targetFiles: string[]): Promise<string[]> {
  const selected = selectRelevantLessons(await allLessons(env), `${issue.title} ${issue.body ?? ""}`, targetFiles);
  console.log("lessons selected", JSON.stringify(selected.map((l) => ({ score: l.score, pinned: l.pinned, lesson: l.lesson.slice(0, 80) }))));
  if (taskId) { try { await insertEvent(env, taskId, "lessons_selected", { count: selected.length, lessons: selected.map((l) => ({ score: l.score, pinned: l.pinned, lesson: l.lesson.slice(0, 160) })) }); } catch { /* logging only */ } }
  return selected.map((l) => l.lesson);
}

/** Quota guard for one tick/request: reserves (atomic CAS + cap
 * re-check) before every Gemini HTTP attempt (audit P1-7). */
interface TickGuard extends QuotaGuard { exhausted: boolean }
function makeQuotaGuard(env: Env, dailyCap: number): TickGuard {
  const guard: TickGuard = {
    exhausted: false,
    async reserve() {
      try { await reserveGeminiRequest(env, dailyCap); }
      catch (e) { if (e instanceof QuotaExhaustedError) guard.exhausted = true; throw e; }
    },
  };
  return guard;
}
async function dailyCapFor(env: Env): Promise<number> {
  const configCap = configNumber(await getConfigValue(env, "gemini_daily_cap"));
  return configCap ?? Number.parseInt(env.GEMINI_DAILY_CAP, 10);
}
/** Post a comment with secrets redacted (audit P1-11). */
async function postComment(env: Env, issueNumber: number, body: string): Promise<void> {
  await createIssueComment(env, issueNumber, redactSecrets(body));
}
const safeError = (message: string, cap = 3500) => redactSecrets(message).slice(0, cap);
/** Raw model output for events: never persisted verbatim if it trips
 * the secret scan (audit P1-11). */
function rawForEvent(raw: string): { raw_output: string; raw_length: number; raw_redacted?: boolean } {
  const redacted = redactSecrets(raw);
  return { raw_output: redacted.slice(0, 4000), raw_length: raw.length, ...(redacted !== raw ? { raw_redacted: true } : {}) };
}

async function runOnce(env: Env): Promise<RunSummary> {
  if (env.AGENTS_ENABLED !== "true") {
    return { status: "disabled", detail: "AGENTS_ENABLED is not true" };
  }
  // Effective mode: Worker AGENT_MODE and Supabase agent_mode must agree
  // to implement; the more restrictive wins (see resolveEffectiveMode).
  const { mode, mismatch } = resolveEffectiveMode(env.AGENT_MODE, await getConfigValue(env, "agent_mode"));
  if (mode === "disabled") {
    return { status: "disabled", detail: `unsupported AGENT_MODE: ${env.AGENT_MODE}` };
  }
  if (mismatch) {
    console.log("agent-orchestrator mode mismatch: worker vs Supabase agent_mode differ; using dry_run");
  }

  const configEnabled = await getConfigValue(env, "agents_enabled");
  if (!isConfigEnabled(configEnabled)) {
    return { status: "disabled", detail: "agent_config.agents_enabled is not true" };
  }

  const dailyCap = await dailyCapFor(env);
  const guard = makeQuotaGuard(env, dailyCap);
  if (Number.isFinite(dailyCap) && (await geminiRequestsToday(env)) >= dailyCap) {
    guard.exhausted = true; // QA polls may still proceed below
  }

  const repo = `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
  const issues = await listReadyIssues(env);

  const summaries: RunSummary[] = [];
  // Head-of-line blocking fix (audit P0-1): only ONE expensive outcome
  // (plan / implementation / Gemini-burning failure) per tick, because
  // starting a second implementation starved the first (#686). Cheap
  // outcomes — retry-capped, skipped, intake-failed, approval-stale,
  // QA polls, and even a poison issue that throws — never block the
  // queue; the scan continues to the next issue.
  let scanned = 0;
  for (const issue of sortByPriority(issues)) {
    if (scanned >= MAX_ISSUES_SCANNED_PER_TICK) break;
    scanned++;
    let summary: RunSummary | null;
    try {
      summary = await processIssue(env, repo, issue, mode, guard);
    } catch (error) {
      summary = { status: "error", issue: issue.number, detail: (error instanceof Error ? error.message : String(error)).slice(0, 300) };
    }
    if (summary) summaries.push(summary);
    if (summary && isExpensiveSummary(summary)) break;
  }
  if (summaries.length) return { status: summaries.map(x=>x.status).join(","), detail: JSON.stringify(summaries) };
  if (guard.exhausted) return { status: "quota_exhausted", detail: `daily Gemini cap ${dailyCap} reached` };
  return { status: "idle", detail: "no eligible agent:ready issue" };
}

/**
 * Process one issue. Returns null when the issue is not eligible right now
 * (untrusted author, already planned, locked) so the caller can look at the
 * next one.
 */
async function processIssue(
  env: Env,
  repo: string,
  issue: GitHubIssue,
  mode: "dry_run" | "implement",
  guard: TickGuard,
): Promise<RunSummary | null> {
  if (!isTrustedAuthor(issue.user.login, env.TRUSTED_AUTHORS)) {
    return null;
  }
  // /agent learn: save human-taught lessons before other processing.
  try {
    for (const { commentId, lesson } of await issueLearnCommands(env, issue.number, env.TRUSTED_AUTHORS)) {
      await insertEvent(env, null, "lesson", { lesson, source: "human_learn", source_issue: issue.number, comment_id: commentId });
      await postComment(env, issue.number, buildLearnConfirmation(lesson, commentId));
    }
  } catch (e) { console.log("learn command processing failed", String(e).slice(0,200)); }
  let existing = await findTask(env, repo, issue.number);
  if (needsIntake(issue.body ?? "") && existing?.state !== "pr_open") { // PR already open: QA polling must not be blocked by a body edit
    // Intake backoff (audit P1-6): failed conversions record a task row
    // with exponential backoff instead of burning quota every tick.
    if (!intakeRetryDue(existing?.plan?.intake, issue.updated_at, Date.now())) return null;
    if (guard.exhausted) return { status: "quota_exhausted", issue: issue.number };
    const claim = await claimTask(env, {
      repo, issue_number: issue.number, issue_title: issue.title,
      state: "queued", target_files: [], attempts: existing?.attempts ?? 0,
      allowedStates: ["queued", "skipped", "failed", "planning", "planned_dry_run", "done", "fix_needed", "implementing"],
    });
    if (!claim) return null; // another tick is converting this issue
    try {
      issue = await ensureStructuredIssue(env, issue, guard);
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "queued",
        target_files: parseTargetFiles(issue.body ?? ""), plan: { issue_hash: issueContentHash(issue.title, issue.body) },
        attempts: 0, lock_expires_at: null, last_error: null });
      existing = await findTask(env, repo, issue.number);
    } catch (e) {
      if (e instanceof QuotaExhaustedError) {
        await releaseLock(env, claim.id, claim.lockToken);
        return { status: "quota_exhausted", issue: issue.number };
      }
      const failures = (existing?.plan?.intake?.failures ?? 0) + 1;
      const backoff = intakeBackoffMs(failures);
      const message = e instanceof Error ? e.message : String(e);
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "skipped",
        target_files: [], attempts: existing?.attempts ?? 0, lock_expires_at: null,
        plan: { intake: { failures, next_retry_at: backoff ? new Date(Date.now() + backoff).toISOString() : null, issue_updated_at: issue.updated_at } },
        last_error: safeError(`intake_failed: ${message}`, 500) });
      const raw = rawOutputOf(e);
      await insertEvent(env, claim.id, "intake_failed", { failures, error: safeError(message, 500), ...(raw ? rawForEvent(raw) : {}) });
      return { status: "intake_failed", issue: issue.number, detail: safeError(message, 300) };
    }
  }
  if (mode === "implement") {
    return processImplement(env, repo, issue, existing, guard);
  }
  if (
    existing &&
    !shouldRetryTask(
      {
        state: existing.state,
        attempts: existing.attempts,
        lockExpiresAt: existing.lock_expires_at,
        updatedAt: existing.updated_at,
      },
      issue.updated_at,
      Date.now(),
    )
  ) {
    return null; // already planned, in flight, or not retryable yet
  }
  if (await issueHasCommentContaining(env, issue.number, PLAN_COMMENT_MARKER)) {
    return null;
  }

  const validation = validateTargetFiles(parseTargetFiles(issue.body ?? ""));
  const attempts = (existing?.attempts ?? 0) + 1;

  if (!validation.ok) {
    const taskId = await upsertTask(env, {
      repo,
      issue_number: issue.number,
      issue_title: issue.title,
      state: "skipped",
      target_files: validation.files,
      attempts,
      last_error: validation.problems.join("; "),
    });
    await insertEvent(env, taskId, "skipped_policy", { problems: validation.problems });
    return { status: "skipped", issue: issue.number, detail: validation.problems.join("; ") };
  }

  // Atomic lock claim (audit P0-2): overlapping ticks cannot both plan.
  const claim = await claimTask(env, {
    repo, issue_number: issue.number, issue_title: issue.title,
    state: "planning", target_files: validation.files, attempts,
    allowedStates: ["queued", "planning", "failed", "skipped", "planned_dry_run"],
  });
  if (!claim) return null; // another tick holds the lock
  const taskId = claim.id;
  await insertEvent(env, taskId, "planning_started", { mode: "dry_run" });

  if (guard.exhausted) { await releaseLock(env, claim.id, claim.lockToken); return { status: "quota_exhausted", issue: issue.number }; }
  try {
    const plan = await planIssue(env, issue, validation.files, await relevantLessons(env, taskId, issue, validation.files), guard);

    if (containsSecret(plan.markdown)) {
      throw new Error("generated plan failed the secret scan; not posting it");
    }

    const comment = [
      PLAN_COMMENT_MARKER,
      "## Agent team plan (dry run)",
      "",
      "This is a plan only. No code has been changed. A human reviews this",
      "before any implementation step is enabled.",
      "",
      plan.markdown,
      "",
      `Target files: ${validation.files.map((file) => `\`${file}\``).join(", ")}`,
    ].join("\n");

    await postComment(env, issue.number, comment);
    await upsertTask(env, {
      repo,
      issue_number: issue.number,
      issue_title: issue.title,
      state: "planned_dry_run",
      target_files: validation.files,
      plan: { markdown: plan.markdown, model: plan.model, issue_hash: issueContentHash(issue.title, issue.body) },
      attempts,
      lock_expires_at: null,
      last_error: null,
    });
    await insertRun(env, {
      task_id: taskId,
      role: "planner",
      status: "succeeded",
      model: plan.model,
      gemini_requests: plan.requests,
      input_tokens: plan.inputTokens,
      output_tokens: plan.outputTokens,
    });
    await insertEvent(env, taskId, "plan_posted", { issue: issue.number });
    return { status: "planned_dry_run", issue: issue.number };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof QuotaExhaustedError) {
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "queued",
        target_files: validation.files, attempts: Math.max(0, attempts - 1), lock_expires_at: null, last_error: message });
      return { status: "quota_exhausted", issue: issue.number };
    }
    await upsertTask(env, {
      repo,
      issue_number: issue.number,
      issue_title: issue.title,
      state: "failed",
      target_files: validation.files,
      attempts,
      lock_expires_at: null,
      last_error: safeError(message, 500),
    });
    await insertRun(env, {
      task_id: taskId,
      role: "planner",
      status: "failed",
      error: safeError(message, 500),
    });
    const raw = rawOutputOf(error);
    await insertEvent(env, taskId, "planning_failed", { error: safeError(message, 500), ...(raw ? rawForEvent(raw) : {}) });
    return { status: "failed", issue: issue.number, detail: message, expensive: true };
  }
}


/** Natural-language intake: Abigail writes Burmese/free text, no issue
 * format needed. Gemini converts it to title/summary/Target Files using the
 * real repo file list; the issue is rewritten in structured form (original
 * text preserved) and a Burmese comment explains what was understood. */
/** Convert free text and evidence-check the chosen files against real
 * contents. One retry with validation feedback; if the second attempt is
 * still name-guessing, fail safe (intake_failed) instead of implementing
 * in the wrong place. */
async function convertAndValidate(env: Env, text: string, guard: QuotaGuard): Promise<ConvertedTask> {
  const repoFiles = await listRepoFiles(env);
  let feedback = "";
  let lastRaw = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const converted = await convertNaturalTask(env, text, repoFiles, feedback, guard);
    lastRaw = converted.rawText;
    const task = sanitizeConvertedTask(converted.task);
    if (!task) { feedback = "no valid target files were produced."; continue; }
    const contents = new Map<string, string | null>();
    const tooLarge: string[] = [];
    for (const f of task.target_files) {
      try {
        const c = await getFileContent(env, f);
        contents.set(f, c?.content ?? null);
      } catch (e) {
        if (e instanceof FileTooLargeError) { tooLarge.push(e.message); contents.set(f, null); }
        else throw e;
      }
    }
    const problems = [...tooLarge, ...validateConvertedFiles(task, repoFiles, contents)];
    if (!problems.length) return withPreferredTestFile(task, repoFiles);
    feedback = problems.join("; ");
  }
  throw new RawOutputError(`natural-language conversion failed file validation: ${feedback}`, lastRaw);
}

async function ensureStructuredIssue(env: Env, issue: GitHubIssue, guard: QuotaGuard): Promise<GitHubIssue> {
  const original = `${issue.title}\n\n${issue.body ?? ""}`.trim();
  if (!needsIntake(issue.body ?? "")) return issue;
  const task = await convertAndValidate(env, original, guard);
  const body = buildStructuredIssueBody(original, task);
  if (containsSecret(body)) throw new Error("converted task failed secret scan");
  await updateIssue(env, issue.number, task.title, body);
  // buildIntakeConfirmation never contains the literal approval command,
  // so this comment cannot approve itself (issue #670).
  await postComment(env, issue.number, buildIntakeConfirmation(task));
  return { ...issue, title: task.title, body };
}

/** QA polling for an already-open draft PR: comment the result once,
 * transition to done / fix_needed (self-heal) / failed, record a lesson. */
async function qaPoll(
  env: Env,
  repo: string,
  issue: GitHubIssue,
  existing: NonNullable<Awaited<ReturnType<typeof findTask>>>,
  targetFiles: string[],
): Promise<RunSummary | null> {
  if (!existing.pr_number) return null;
  // Atomic lock claim so overlapping ticks cannot double-comment QA
  // results or double-record lessons (audit P0-2).
  const claim = await claimTask(env, {
    repo, issue_number: issue.number, issue_title: issue.title,
    state: "pr_open", target_files: targetFiles, attempts: existing.attempts,
    branch: existing.branch, allowedStates: ["pr_open"],
  });
  if (!claim) return { status: "qa_pending", issue: issue.number, detail: "locked by another tick" };
  const checks = await prCheckSummary(env, existing.pr_number);
  const qaAction = decideQaAction(checks, Date.parse(existing.updated_at ?? "") || Date.now(), Date.now());
  if (qaAction === "wait") {
    await releaseLock(env, claim.id, claim.lockToken);
    return { status: "qa_pending", issue: issue.number, detail: JSON.stringify({ total: checks.total, completed: checks.completed, failed: checks.failed, pending: checks.pending }) };
  }
  const passed = qaAction === "passed";
  // Exact QA feedback (failing check, file:line annotations, error
  // excerpt) is stored as last_error so self-heal fixes the real error
  // instead of guessing from a count (live test #678).
  const qaFeedback = passed ? "" : redactSecrets(formatQaFeedback(existing.pr_number, checks, checks.failedChecks));
  const marker = qaResultMarker(existing.pr_number, existing.attempts, passed);
  if (!(await issueHasCommentContaining(env, issue.number, marker))) {
    await postComment(env, issue.number, [marker, `## Agent QA ${passed ? "passed ✅" : "failed ❌"}`, "", `Draft PR #${existing.pr_number}: ${checks.completed}/${checks.total} checks completed, ${checks.failed} failed.`, passed ? "Ready for Abigail to review and merge. The agent will not merge." : qaFeedback].join("\n"));
  }
  const heal = !passed && shouldSelfHeal(existing.attempts);
  await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: passed ? "done" : heal ? "fix_needed" : "failed", target_files: targetFiles, attempts: existing.attempts, branch: existing.branch, pr_number: existing.pr_number, lock_expires_at: null, last_error: passed ? null : qaFeedback });
  await insertEvent(env, existing.id, "lesson", { lesson: passed
    ? formatExactLesson(targetFiles.join(", "), `none — issue #${issue.number} passed QA`, "repeat this approach for similar files")
    : formatQaLesson(targetFiles.join(", "), issue.number, qaFeedback) });
  await insertRun(env, { task_id: existing.id, role: "qa", status: passed ? "succeeded" : "failed", error: passed ? undefined : "checks failed" });
  await insertEvent(env, existing.id, passed ? "qa_passed" : "qa_failed", { total: checks.total, completed: checks.completed, failed: checks.failed, failed_checks: checks.failedChecks.map((c) => c.name), pr: existing.pr_number });
  return { status: passed ? "qa_passed" : heal ? "qa_failed_self_heal_queued" : "qa_failed", issue: issue.number };
}

/** Branch + commit + draft PR step. Shared by fresh implementation and
 * resume-after-death (#686): reviewed files persisted in plan.reviewed
 * let a later cycle finish this step without re-calling Gemini. */
interface PrStepOpts {
  issueHash?: string;
  approvalEpoch?: string | null;
  baseFileShas?: Record<string, string | null>;
}
async function openDraftPrStep(
  env: Env, repo: string, issue: GitHubIssue, taskId: string,
  targetFiles: string[], planMarkdown: string, attempts: number,
  branch: string, summary: string,
  changed: Array<{ path: string; content: string }>,
  opts: PrStepOpts = {},
): Promise<RunSummary> {
  // Branch-base staleness (audit P0-5): if main moved under any target
  // file since implementation read it, reviewed content would revert
  // newer main. Abort and re-implement on the new base instead.
  if (opts.baseFileShas) {
    const currentShas: Record<string, string | null> = {};
    for (const f of changed) {
      const c = await getFileContent(env, f.path);
      currentShas[f.path] = c?.sha ?? null;
    }
    const stale = baseStaleFiles(opts.baseFileShas, currentShas);
    if (stale.length) throw new BaseStaleError(stale);
  }
  let pr = await findOpenPr(env, branch);
  if (!pr) {
    // No open PR: a leftover agent branch behind main is reset to
    // current main so the PR base is never stale. With an open PR the
    // branch is left alone (self-heal overwrites target files only).
    const head = await getBranchHeadSha(env, branch);
    if (head && (await branchBehindBy(env, branch)) > 0) {
      await deleteBranch(env, branch);
      await insertEvent(env, taskId, "stale_branch_reset", { branch });
    }
  }
  await ensureBranch(env, branch);
  for (const f of changed) await putFileOnBranch(env, branch, f.path, f.content, `agent: implement #${issue.number} (${f.path})`);
  if (!pr) pr = await createDraftPr(env, branch, `[agent] ${issue.title}`.slice(0, 120),
    redactSecrets(["Draft PR opened by the agent team. **Do not auto-merge — Abigail reviews and merges.**", "", `Closes #${issue.number}`, "", "## Summary", summary, "", "## Approved plan", planMarkdown, "", "## QA", "- Policy/secret/size checks passed in Worker", "- CI checks on this PR are the QA gate; result will be commented on the issue"].join("\n")));
  await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "pr_open", target_files: targetFiles, plan: { markdown: planMarkdown, issue_hash: opts.issueHash, approval_epoch: opts.approvalEpoch ?? null }, attempts, branch, pr_number: pr.number, lock_expires_at: null, last_error: null });
  if (!(await issueHasCommentContaining(env, issue.number, prMarker(pr.number)))) {
    await postComment(env, issue.number, [prMarker(pr.number), "## Agent implementation ready (draft PR)", "", summary, "", `Draft PR: ${pr.html_url}`, "", "QA: CI checks running. Abigail reviews and merges — the agent will not merge to main."].join("\n"));
  }
  await insertEvent(env, taskId, "draft_pr_opened", { pr: pr.number, branch, files: changed.map((f) => f.path) });
  return { status: "pr_open", issue: issue.number, detail: pr.html_url };
}

async function processImplement(env: Env, repo: string, issue: GitHubIssue, existing: Awaited<ReturnType<typeof findTask>>, guard: TickGuard): Promise<RunSummary | null> {
  const validation = validateTargetFiles(parseTargetFiles(issue.body ?? ""));
  const attempts = (existing?.attempts ?? 0) + 1;
  const action = decideImplementAction(existing, Date.now());
  if (action === "skip" && existing && retryCapReached(existing)) {
    // Clear stop + report instead of looping forever (2027-01-02 upgrade).
    if (!(await issueHasCommentContaining(env, issue.number, retryCapMarker(existing.attempts)))) {
      await postComment(env, issue.number, [retryCapMarker(existing.attempts), "## Agent team stopped: retry cap reached", "", `Attempts: ${existing.attempts}. Last error: ${existing.last_error ?? "(none)"}`, "", "The team will not retry this automatically. Abigail: edit the issue or remove/re-add the agent:ready label to restart."].join("\n"));
      await insertEvent(env, existing.id, "retry_cap_reached", { attempts: existing.attempts, state: existing.state });
    }
    return { status: "retry_cap_reached", issue: issue.number };
  }
  if (action === "wait" || action === "skip") return null;

  // Approval bound to exact issue content (audit P0-4): an approval made
  // before the last body edit, or against a different content hash than
  // the stored plan/reviewed files, no longer counts. The old plan and
  // reviewed files are discarded and a fresh approval is required.
  const issueHash = issueContentHash(issue.title, issue.body);
  const storedHash = existing?.plan?.issue_hash ?? null;
  const approvalEpoch = existing?.plan?.approval_epoch ?? null;
  const approvedLabel = env.AGENT_APPROVED_LABEL ?? "agent:approved";
  const { approvalAt } = await issueApprovalInfo(env, issue.number, env.TRUSTED_AUTHORS);
  const lastEditedAt = approvalAt || storedHash ? await issueLastEditedAt(env, issue.number) : null;
  const binding = {
    approvalAt, lastEditedAt, approvalEpoch,
    labelApproved: hasLabel(issue, approvedLabel),
    storedHash, currentHash: issueHash,
  };
  if (!approvalIsCurrent(binding)) {
    if (action !== "qa" && approvalIsStale(binding)) {
      const epoch = lastEditedAt && approvalAt && approvalAt < lastEditedAt
        ? lastEditedAt : new Date().toISOString();
      const taskId = await upsertTask(env, {
        repo, issue_number: issue.number, issue_title: issue.title,
        state: existing?.state ?? "queued", target_files: validation.files,
        plan: { issue_hash: issueHash, approval_epoch: epoch },
        attempts: existing?.attempts ?? 0, branch: existing?.branch ?? null,
        pr_number: existing?.pr_number ?? null, lock_expires_at: null,
        last_error: "approval stale: issue was edited after approval; old plan/reviewed files discarded, fresh approval required",
      });
      if (!(await issueHasCommentContaining(env, issue.number, approvalStaleMarker(issueHash)))) {
        await postComment(env, issue.number, [
          approvalStaleMarker(issueHash),
          "## Agent team: approval no longer matches this issue",
          "",
          "The issue was edited after it was approved, so the old approval, plan and any reviewed files were discarded for safety.",
          "Abigail: please check the current issue text, then post the approval command again on its own line if it is correct.",
        ].join("\n"));
      }
      await insertEvent(env, taskId, "approval_stale", { issue_hash: issueHash, stored_hash: storedHash });
      return { status: "approval_stale", issue: issue.number };
    }
    return null; // human approval gate: label or trusted approval comment
  }
  // Content changed but a fresh approval postdates the edit: the old
  // plan/reviewed files were made against different text, discard them.
  const contentChanged = storedHash !== null && storedHash !== issueHash;
  const planMarkdown0 = contentChanged ? "" : existing?.plan?.markdown ?? "";

  if (action === "qa" && existing?.pr_number) {
    return qaPoll(env, repo, issue, existing, validation.files);
  }
  if (action === "recover_pr" && existing) {
    // Issue #674: a previous run opened the draft PR but died before
    // recording pr_open/pr_number, leaving the task stuck in
    // "implementing" with QA never polling. Adopt the open PR on the
    // task branch, record it, and go straight to QA polling.
    const branch = existing.branch ?? branchNameForIssue(issue.number);
    const pr = await findOpenPr(env, branch);
    if (pr) {
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "pr_open", target_files: validation.files, attempts: existing.attempts, branch, pr_number: pr.number, lock_expires_at: null, last_error: null });
      await insertEvent(env, existing.id, "draft_pr_recovered", { pr: pr.number, branch, previous_state: existing.state });
      return qaPoll(env, repo, issue, { ...existing, state: "pr_open", branch, pr_number: pr.number }, validation.files);
    }
    // No PR was ever opened and the lock expired: the previous run died
    // mid-implementation. If Reviewer already PASSed, reviewed files were
    // persisted — finish the PR step directly, no Gemini re-call (#686).
    // Reviewed files are only resumed when the issue content is unchanged.
    const reviewed = contentChanged ? null : existing.plan?.reviewed;
    if (reviewed?.files?.length && existing.attempts < 6) {
      const claim = await claimTask(env, {
        repo, issue_number: issue.number, issue_title: issue.title,
        state: "implementing", target_files: validation.files,
        attempts: existing.attempts, branch, allowedStates: ["implementing", "pr_open"],
      });
      if (!claim) return null; // another tick holds the lock
      try {
        return await openDraftPrStep(env, repo, issue, existing.id, validation.files,
          planMarkdown0, existing.attempts, branch,
          reviewed.summary, reviewed.files,
          { issueHash, approvalEpoch, baseFileShas: reviewed.base_file_shas });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof BaseStaleError) {
          await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "fix_needed", target_files: validation.files, plan: { markdown: planMarkdown0, issue_hash: issueHash, approval_epoch: approvalEpoch }, attempts: existing.attempts + 1, branch, lock_expires_at: null, last_error: safeError(message) });
          await insertEvent(env, existing.id, "base_stale", { files: error.staleFiles });
          return { status: "base_stale", issue: issue.number, detail: message };
        }
        // Bound resume retries: each failed resume counts an attempt;
        // at 6 the cap report below fires instead of looping forever.
        await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "implementing", target_files: validation.files, attempts: existing.attempts + 1, branch, lock_expires_at: new Date(Date.now() - 1000).toISOString(), last_error: safeError(message) });
        await insertEvent(env, existing.id, "pr_step_resume_failed", { error: safeError(message, 500) });
        return { status: "failed", issue: issue.number, detail: message };
      }
    }
    // Attempt cap: report instead of silently returning null (#686).
    if (existing.attempts >= 3) {
      if (!(await issueHasCommentContaining(env, issue.number, retryCapMarker(existing.attempts)))) {
        await postComment(env, issue.number, [retryCapMarker(existing.attempts), "## Agent team stopped: retry cap reached", "", `Attempts: ${existing.attempts}. The previous run died mid-implementation with no PR opened. Last error: ${existing.last_error ?? "(none — worker died silently)"}`, "", "The team will not retry this automatically. Abigail: edit the issue or remove/re-add the agent:ready label to restart."].join("\n"));
        await insertEvent(env, existing.id, "retry_cap_reached", { attempts: existing.attempts, state: existing.state });
      }
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "failed", target_files: validation.files, attempts: existing.attempts, branch, lock_expires_at: null, last_error: existing.last_error ?? "retry cap reached after worker died mid-implementation" });
      return { status: "retry_cap_reached", issue: issue.number };
    }
  }
  if (!validation.ok) return { status: "skipped", issue: issue.number, detail: validation.problems.join("; ") };
  if (guard.exhausted) return { status: "quota_exhausted", issue: issue.number };
  const branch = branchNameForIssue(issue.number);
  // Atomic lock claim (audit P0-2): exactly one tick implements.
  const claim = await claimTask(env, {
    repo, issue_number: issue.number, issue_title: issue.title,
    state: "implementing", target_files: validation.files, attempts, branch,
    allowedStates: ["queued", "planning", "planned_dry_run", "implementing", "fix_needed", "failed", "skipped"],
  });
  if (!claim) return null; // another tick holds the lock
  const taskId = claim.id;
  await insertEvent(env, taskId, "implementing_started", { branch });
  let reviewedPersisted = false;
  try {
    const lessons = await relevantLessons(env, taskId, issue, validation.files); // fetched once, reused by planner/implementer/reviewer
    let planMarkdown = planMarkdown0;
    if (!planMarkdown) {
      const plan = await planIssue(env, issue, validation.files, lessons, guard);
      if (containsSecret(plan.markdown)) throw new RawOutputError("generated plan failed the secret scan; not using it", plan.markdown);
      planMarkdown = plan.markdown;
      // Persist the plan immediately: if this tick dies mid-implementation,
      // the next cycle resumes instead of re-planning from scratch (#686).
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "implementing", target_files: validation.files, plan: { markdown: planMarkdown, issue_hash: issueHash, approval_epoch: approvalEpoch }, attempts, branch, lock_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(), last_error: null });
      await insertRun(env, { task_id: taskId, role: "planner", status: "succeeded", model: plan.model, gemini_requests: plan.requests, input_tokens: plan.inputTokens, output_tokens: plan.outputTokens });
    }
    const current: Array<{ path: string; content: string | null }> = [];
    const baseFileShas: Record<string, string | null> = {};
    for (const f of validation.files) {
      const c = await getFileContent(env, f);
      current.push({ path: f, content: c?.content ?? null });
      baseFileShas[f] = c?.sha ?? null;
    }
    const baseMainSha = await getMainHeadSha(env);
    // Structured-issue evidence guard (item 2): dead-end target files
    // are rejected deterministically before any Gemini spend.
    const structuredProblems = structuredFileProblems(`${issue.title} ${issue.body ?? ""}`, current);
    if (structuredProblems.length) throw new RawOutputError(`target file evidence check failed: ${structuredProblems.join("; ")}`, "");
    // Task splitting: chunks of <=3 files (source+test together), each
    // implemented, deterministically checked and reviewed separately.
    // Completed chunks persist in plan.split; a tick that dies mid-task
    // resumes from the next chunk instead of redoing finished work.
    // Reuse only on implementing-resume: fix_needed/failed retries carry
    // feedback that may require changing an already-done chunk.
    const chunks = splitTargetFiles(validation.files);
    let resumed = !contentChanged && existing?.state === "implementing" ? existing.plan?.split ?? null : null;
    if (resumed?.base_file_shas && baseStaleFiles(resumed.base_file_shas, baseFileShas).length) resumed = null; // main moved: redo chunks on new base
    const changedByPath = new Map<string, { path: string; content: string }>(
      (resumed?.done_files ?? []).map((f) => [f.path, f]));
    const summaries: string[] = [...(resumed?.summaries ?? [])];
    let implModel = ""; let implRequests = 0;
    let implInput: number | null = null; let implOutput: number | null = null;
    for (let ci = resumed?.done_chunks ?? 0; ci < chunks.length; ci++) {
      const chunkFiles = chunks[ci];
      const chunkCurrent = current.filter((c) => chunkFiles.includes(c.path));
      const chunkPlan = chunks.length > 1
        ? `${planMarkdown}\n\nTASK SPLIT: this is chunk ${ci + 1}/${chunks.length}. Implement ONLY these files in this chunk: ${chunkFiles.join(", ")}. Other chunks are handled separately; do not edit or depend on unfinished chunk files beyond existing exports.`
        : planMarkdown;
      const impl = await implementIssue(env, issue, chunkPlan, chunkCurrent, lessons, retryFeedback(existing), guard);
      implModel = impl.model; implRequests += impl.requests;
      implInput = (implInput ?? 0) + (impl.inputTokens ?? 0);
      implOutput = (implOutput ?? 0) + (impl.outputTokens ?? 0);
      // Deterministic checks BEFORE the reviewer: size guard, truncation,
      // search-replace applicability, secret scan, missing imports.
      const problems = validateFileEdits(impl.files, chunkFiles, chunkCurrent);
      if (problems.length) throw new RawOutputError(`QA policy check failed (chunk ${ci + 1}/${chunks.length}): ${problems.join("; ")}`, impl.rawText);
      const appliedAll = applyFileEdits(chunkCurrent, impl.files);
      if ("error" in appliedAll) throw new RawOutputError(appliedAll.error, impl.rawText);
      const finalFiles = appliedAll.files;
      const chunkChanged = finalFiles.filter((f) => chunkCurrent.find((c) => c.path === f.path)?.content !== f.content);
      const review = await reviewImplementation(env, issue, finalFiles, lessons, guard, chunkCurrent);
      await insertRun(env, { task_id: taskId, role: "reviewer", status: review.verdict === "PASS" ? "succeeded" : "failed", model: review.model, gemini_requests: review.requests, input_tokens: review.inputTokens, output_tokens: review.outputTokens });
      await insertEvent(env, taskId, "review_completed", { verdict: review.verdict, chunk: ci + 1, chunks: chunks.length, reviewer_model: review.model });
      if (review.verdict === "BLOCK") throw new RawOutputError(`Reviewer blocked (chunk ${ci + 1}/${chunks.length}): ${review.markdown.slice(0, 3200)}`, impl.rawText);
      for (const f of chunkChanged) changedByPath.set(f.path, f);
      if (impl.summary) summaries.push(impl.summary);
      if (chunks.length > 1) {
        await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "implementing", target_files: validation.files, plan: { markdown: planMarkdown, issue_hash: issueHash, approval_epoch: approvalEpoch, split: { done_chunks: ci + 1, done_files: [...changedByPath.values()], summaries, base_file_shas: baseFileShas } }, attempts, branch, lock_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(), last_error: null });
        await insertEvent(env, taskId, "chunk_completed", { chunk: ci + 1, chunks: chunks.length, files: chunkChanged.map((f) => f.path) });
      }
    }
    const changed = [...changedByPath.values()];
    if (!changed.length) throw new RawOutputError("implementer produced no changes", "");
    const summary = summaries.join(" ") || "Agent implementation.";
    // Persist reviewed files BEFORE the PR step (#686): if this invocation
    // dies during branch/commit/PR calls, the next cycle resumes the PR
    // step from plan.reviewed instead of re-implementing via Gemini.
    // Base SHAs are persisted too, so a resume can detect main moving.
    await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "implementing", target_files: validation.files, plan: { markdown: planMarkdown, issue_hash: issueHash, approval_epoch: approvalEpoch, reviewed: { summary, files: changed, base_main_sha: baseMainSha, base_file_shas: baseFileShas } }, attempts, branch, lock_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(), last_error: null });
    reviewedPersisted = true;
    await insertEvent(env, taskId, "reviewed_files_persisted", { files: changed.map((f) => f.path), base_main_sha: baseMainSha, chunks: chunks.length });
    const prResult = await openDraftPrStep(env, repo, issue, taskId, validation.files, planMarkdown, attempts, branch, summary, changed,
      { issueHash, approvalEpoch, baseFileShas });
    await insertRun(env, { task_id: taskId, role: "implementer", status: "succeeded", model: implModel, gemini_requests: implRequests, input_tokens: implInput, output_tokens: implOutput });
    return prResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof BaseStaleError) {
      // Discard reviewed files; next tick re-implements on the new base.
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "fix_needed", target_files: validation.files, plan: { markdown: planMarkdown0, issue_hash: issueHash, approval_epoch: approvalEpoch }, attempts, branch, lock_expires_at: null, last_error: safeError(message) });
      await insertEvent(env, taskId, "base_stale", { files: error.staleFiles });
      return { status: "base_stale", issue: issue.number, detail: message, expensive: true };
    }
    if (message.startsWith("target file evidence check failed:") && !reviewedPersisted) {
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "skipped", target_files: validation.files, attempts: Math.max(0, attempts - 1), branch, lock_expires_at: null, last_error: safeError(message, 500) });
      await insertEvent(env, taskId, "skipped_policy", { problems: [message] });
      return { status: "skipped", issue: issue.number, detail: message };
    }
    if (error instanceof FileTooLargeError && !reviewedPersisted) {
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: "skipped", target_files: validation.files, attempts: Math.max(0, attempts - 1), branch, lock_expires_at: null, last_error: safeError(message, 500) });
      return { status: "skipped", issue: issue.number, detail: message };
    }
    if (error instanceof QuotaExhaustedError && !reviewedPersisted) {
      // Quota is not the task's fault: do not burn an attempt.
      await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: attempts > 1 ? "fix_needed" : "queued", target_files: validation.files, attempts: Math.max(0, attempts - 1), branch, lock_expires_at: null, last_error: message });
      return { status: "quota_exhausted", issue: issue.number };
    }
    // PR-step failure after PASS: stay "implementing" with expired lock so
    // next cycle resumes from plan.reviewed instead of re-calling Gemini.
    await upsertTask(env, { repo, issue_number: issue.number, issue_title: issue.title, state: reviewedPersisted ? "implementing" : stateAfterFailure(attempts), target_files: validation.files, attempts, branch, lock_expires_at: reviewedPersisted ? new Date(Date.now() - 1000).toISOString() : null, last_error: safeError(message) });
    await insertRun(env, { task_id: taskId, role: "implementer", status: "failed", error: safeError(message, 500) });
    const raw = rawOutputOf(error);
    await insertEvent(env, taskId, "implementing_failed", { error: safeError(message, 500), ...(raw ? rawForEvent(raw) : {}) });
    return { status: "failed", issue: issue.number, detail: message, expensive: true };
  }
}

// /task + /run burst guard (item 5): per-IP in-memory rate limit,
// constant-time admin token compare, task text length cap.
const endpointHits = new Map<string, number[]>();
export const MAX_TASK_TEXT_CHARS = 4000;
function adminAuthed(request: Request, env: Env): boolean {
  return !!env.ADMIN_TRIGGER_TOKEN &&
    constantTimeEqual(request.headers.get("x-admin-token") ?? "", env.ADMIN_TRIGGER_TOKEN);
}
function endpointRateLimited(request: Request, bucket: string, maxHits: number): boolean {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return rateLimitExceeded(endpointHits, `${bucket}:${ip}`, Date.now(), maxHits);
}

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        // Heartbeat: every tick leaves a trace in agent_events, including
        // disabled/idle/error outcomes, so a silent run is impossible to
        // confuse with a cron that never fired. Best-effort: if Supabase is
        // unreachable the console log is the fallback record.
        let summary: RunSummary;
        try {
          summary = await runOnce(env);
        } catch (error) {
          summary = {
            status: "error",
            detail: error instanceof Error ? error.message : String(error),
          };
        }
        console.log("agent-orchestrator", JSON.stringify(summary));
        try {
          await insertEvent(env, null, "heartbeat", {
            ...summary,
            cron: controller.cron,
            mode: env.AGENT_MODE,
            worker_enabled: env.AGENTS_ENABLED === "true",
          });
        } catch (error) {
          console.error("agent-orchestrator heartbeat failed", String(error));
        }
        // Daily heartbeat retention cleanup (best-effort, ~00:00 UTC).
        const now = new Date();
        if (now.getUTCHours() === 0 && now.getUTCMinutes() < 5) {
          try { await deleteOldHeartbeats(env, 30); await deleteOldEvents(env, 90); }
          catch (error) { console.error("agent-orchestrator heartbeat cleanup failed", String(error)); }
        }
      })(),
    );
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      let configMode: unknown = null;
      try { configMode = await getConfigValue(env, "agent_mode"); } catch { /* report worker mode only */ }
      const { mode, mismatch } = resolveEffectiveMode(env.AGENT_MODE, configMode);
      return Response.json({
        ok: true,
        mode,
        worker_mode: env.AGENT_MODE,
        config_mode: typeof configMode === "string" ? configMode : null,
        mode_mismatch: mismatch,
        enabled: env.AGENTS_ENABLED === "true",
      });
    }

    if (request.method === "GET" && url.pathname === "/status") {
      try {
        const configMode = await getConfigValue(env, "agent_mode");
        const { mode, mismatch } = resolveEffectiveMode(env.AGENT_MODE, configMode);
        const base = { ok: true, mode, worker_mode: env.AGENT_MODE,
          config_mode: typeof configMode === "string" ? configMode : null, mode_mismatch: mismatch,
          enabled: env.AGENTS_ENABLED === "true" };
        // Usage/task detail only with the admin token (audit P2);
        // unauthenticated callers get the minimal health shape.
        const authed = adminAuthed(request, env);
        if (!authed) return Response.json(base);
        return Response.json({ ...base,
          gemini_today: await geminiRequestsToday(env), tasks: await taskStateCounts(env) });
      } catch (e) { return Response.json({ ok: false, detail: String(e) }, { status: 500 }); }
    }

    // Natural-language task intake: achi relays Abigail's Burmese request
    // verbatim; Worker converts it, opens a structured agent:ready issue,
    // and (approve:true) posts the trusted approval so the team starts.
    if (request.method === "POST" && url.pathname === "/task") {
      if (!env.ADMIN_TRIGGER_TOKEN) return new Response("not found", { status: 404 });
      if (!adminAuthed(request, env)) return new Response("unauthorized", { status: 401 });
      if (endpointRateLimited(request, "task", 10)) return Response.json({ status: "error", detail: "rate limited" }, { status: 429 });
      try {
        const payload = (await request.json()) as { text?: string; approve?: boolean };
        const text = (payload.text ?? "").trim();
        if (!text) return Response.json({ status: "error", detail: "text required" }, { status: 400 });
        if (text.length > MAX_TASK_TEXT_CHARS) return Response.json({ status: "error", detail: `text too long (max ${MAX_TASK_TEXT_CHARS} chars)` }, { status: 400 });
        if (containsSecret(text)) return Response.json({ status: "error", detail: "secret scan failed" }, { status: 400 });
        const task = await convertAndValidate(env, text, makeQuotaGuard(env, await dailyCapFor(env)));
        const issue = await createIssue(env, task.title, buildStructuredIssueBody(text, task), [env.AGENT_LABEL]);
        // Admin-token-authorized relay approval: exact command, own line,
        // no orchestrator marker — the one intentional self-posted approval.
        if (payload.approve) await createIssueComment(env, issue.number, "/agent approve");
        return Response.json({ status: "created", issue: issue.number, url: issue.html_url, title: task.title, target_files: task.target_files });
      } catch (error) {
        return Response.json({ status: "error", detail: error instanceof Error ? error.message : String(error) }, { status: 500 });
      }
    }
    // Manual trigger for testing, only when an admin token secret is set.
    if (request.method === "POST" && url.pathname === "/run") {
      if (!env.ADMIN_TRIGGER_TOKEN) {
        return new Response("not found", { status: 404 });
      }
      if (!adminAuthed(request, env)) {
        return new Response("unauthorized", { status: 401 });
      }
      if (endpointRateLimited(request, "run", 30)) return Response.json({ status: "error", detail: "rate limited" }, { status: 429 });
      try {
        const summary = await runOnce(env);
        return Response.json(summary);
      } catch (error) {
        return Response.json(
          {
            status: "error",
            detail: error instanceof Error ? error.message : String(error),
          },
          { status: 500 },
        );
      }
    }

    return new Response("not found", { status: 404 });
  },
};
