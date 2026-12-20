import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mergeGoalPlanIntoQueue } from "./goal-plan-queue.mjs";
import { isTrustedAgentComment, parseAgentGoalPlanComment, TRUSTED_AGENT_LOGIN } from "./import-parser.mjs";
export { isTrustedAgentComment, TRUSTED_AGENT_LOGIN };
import { reconcileChiefProposalReview } from "./chief-proposal-queue.mjs";
import { collectMaintenanceEvidenceFromGitHub } from "./collect-maintenance-evidence.mjs";
import { writeQueueStatePair } from "./queue-state-persistence.mjs";
import { evaluateReleaseEvidence } from "./release-evidence.mjs";
import { parseNoOpEvidenceComment } from "./no-op-evidence.mjs";

const ROOT = process.cwd();
const QUEUE_PATH = path.join(ROOT, ".github/agents/tasks.json");
const MAX_ATTEMPTS = 4;


async function importOwnerGoalPlans(queue, { getOwnerIssues, getIssueComments, repositoryOwner, now }) {
  if (typeof getOwnerIssues !== "function") return { queue, changed: 0, warnings: [] };
  if (typeof repositoryOwner !== "string" || !repositoryOwner.trim()) {
    throw new Error("Repository owner is required for standalone Goal Plan import.");
  }
  let issues;
  try {
    issues = await getOwnerIssues();
  } catch (error) {
    return {
      queue,
      changed: 0,
      warnings: ["Owner task issue discovery failed; standalone Goal Plan import was skipped: " + String(error?.message || error).slice(0, 240)],
    };
  }
  if (!Array.isArray(issues)) {
    return { queue, changed: 0, warnings: ["Owner task issue discovery returned an invalid response; standalone Goal Plan import was skipped."] };
  }
  let nextQueue = queue;
  let changed = 0;
  const warnings = [];

  for (const issue of issues) {
    const issueNumber = issue?.number;
    const issueBody = issue?.body;
    if (!Number.isSafeInteger(issueNumber) || issueNumber < 1 ||
        issue?.user?.login?.toLowerCase() !== repositoryOwner.toLowerCase() ||
        issue.pull_request || typeof issueBody !== "string" ||
        !issueBody.includes("<!-- ai-agent-task -->")) continue;

    let comments;
    try {
      comments = await getIssueComments(issueNumber);
      if (!Array.isArray(comments)) throw new Error("Issue comments response was not an array.");
    } catch (error) {
      warnings.push("Could not inspect owner task issue #" + issueNumber + ": " + String(error?.message || error).slice(0, 240));
      continue;
    }

    const planComments = comments.filter((comment) =>
      isTrustedAgentComment(comment) && typeof comment.body === "string" && comment.body.includes("<!-- agent-goal-plan-v1")
    );
    for (const comment of planComments) {
      const parsed = parseAgentGoalPlanComment(comment);
      if (!parsed.success) {
        warnings.push("Ignored invalid Goal Plan on owner task issue #" + issueNumber + ": " + parsed.error.slice(0, 300));
        continue;
      }
      try {
        const merged = mergeGoalPlanIntoQueue(nextQueue, parsed.payload, { now });
        if (merged.addedTaskIds.length) {
          nextQueue = merged.queue;
          changed += merged.addedTaskIds.length;
        }
      } catch (error) {
        warnings.push("Ignored invalid Goal Plan on owner task issue #" + issueNumber + ": " + String(error?.message || error).slice(0, 300));
      }
    }
  }

  return { queue: nextQueue, changed, warnings };
}

function preserveCheckpoint(previous, next) {
  const prior = typeof previous === "string" ? previous.trim().slice(0, 2000) : "";
  const update = typeof next === "string" ? next.trim() : "";
  if (!update || prior === update) return prior;
  if (!prior) return update.slice(0, 2000);
  const separator = "\n\n";
  const remaining = 2000 - prior.length - separator.length;
  if (remaining <= 0) return prior;
  return prior + separator + update.slice(0, remaining);
}

function isTrustedMarker(comment, pattern) {
  return isTrustedAgentComment(comment) && typeof comment.body === "string" && pattern.test(comment.body);
}

export async function reconcileQueue(queue, { getIssueComments, getOwnerIssues, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, getWorkflowRun, getWorkflowJobs, getMaintenanceEvidence, roadmapMarkdown = "", now = Date.now() }) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Invalid queue schema.");
  let maintenanceEvidence;
  if (typeof getMaintenanceEvidence === "function") {
    try {
      maintenanceEvidence = await getMaintenanceEvidence();
    } catch (error) {
      maintenanceEvidence = null;
      console.warn("External maintenance evidence unavailable; external proposals will be revalidated as absent: " + String(error?.message || error).slice(0, 240));
    }
  }
  const standaloneImport = await importOwnerGoalPlans(queue, {
    getOwnerIssues,
    getIssueComments,
    repositoryOwner,
    now,
  });
  queue = standaloneImport.queue;
  let changed = standaloneImport.changed;
  for (const task of queue.tasks) {
    if (!["in_progress", "awaiting_validation", "retry_wait"].includes(task.status) || !task.issue_url) continue;
    if (task.reconciliation_warning) {
      delete task.reconciliation_warning;
      changed++;
    }
    try {
      changed += await reconcileTask(queue, task, { getIssueComments, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, getWorkflowRun, getWorkflowJobs, roadmapMarkdown, maintenanceEvidence, now });
    } catch (error) {
      task.reconciliation_warning = String(error?.message || error).slice(0, 500);
      task.updated_at = new Date(now).toISOString();
      changed++;
    }
  }
  if (changed) queue.updated_at = new Date(now).toISOString();
  return { queue, changed, warnings: standaloneImport.warnings };
}

async function reconcileTask(queue, task, { getIssueComments, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, getWorkflowRun, getWorkflowJobs, roadmapMarkdown, maintenanceEvidence, now }) {
  let changed = 0;
  const issueMatch = task.issue_url.match(/\/issues\/(\d+)(?:$|[?#])/);
  if (!issueMatch) return 0;
  const comments = await getIssueComments(Number(issueMatch[1]));
  const goalPlanComments = comments.filter((comment) =>
    isTrustedAgentComment(comment) && typeof comment.body === "string" && comment.body.includes("<!-- agent-goal-plan-v1")
  );
  for (const comment of goalPlanComments) {
    const parsed = parseAgentGoalPlanComment(comment);
    if (!parsed.success) {
      task.reconciliation_warning = "Ignored malformed goal-plan checkpoint on issue #" + issueMatch[1] + ": " + parsed.error.slice(0, 300);
      task.updated_at = new Date(now).toISOString();
      changed++;
      continue;
    }
    const mergedPlan = mergeGoalPlanIntoQueue(queue, parsed.payload, { now });
    if (mergedPlan.addedTaskIds.length) {
      queue.tasks = mergedPlan.queue.tasks;
      queue.updated_at = mergedPlan.queue.updated_at;
      changed++;
    }
  }
  const chiefResult = reconcileChiefProposalReview(queue, comments, { roadmapMarkdown, maintenanceEvidence, issueNumber: issueMatch[1], now });
  if (chiefResult.addedTaskIds.length) {
    queue.tasks = chiefResult.queue.tasks;
    queue.updated_at = chiefResult.queue.updated_at;
    changed += chiefResult.addedTaskIds.length;
    console.log("Imported Chief-approved roadmap tasks: " + chiefResult.addedTaskIds.join(", "));
  }
  const failureIndex = comments.findLastIndex((comment) =>
    isTrustedMarker(comment, /<!-- agent-task-failure:[A-Za-z0-9+/=]+ -->/)
  );
  const prIndex = comments.findLastIndex((comment) =>
    isTrustedMarker(comment, /validated pull request:/i)
  );
  const noOpIndex = comments.findLastIndex((comment) =>
    isTrustedMarker(comment, /<!-- agent-task-noop-v1:[A-Za-z0-9+/=]+ -->/)
  );
  if (noOpIndex > Math.max(failureIndex, prIndex)) {
    const comment = comments[noOpIndex];
    if (!Number.isSafeInteger(comment.id) || comment.id < 1 || !Number.isFinite(Date.parse(comment.created_at || ""))) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "No-op completion marker is missing a valid GitHub comment identity or timestamp.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    if (task.last_noop_comment_id === comment.id) return changed;
    const createdAt = Date.parse(comment.created_at);
    const taskStartedAt = Date.parse(task.started_at || task.updated_at || task.created_at || "");
    if (Number.isFinite(taskStartedAt) && createdAt <= taskStartedAt) {
      task.last_noop_comment_id = comment.id;
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    const parsed = parseNoOpEvidenceComment(comment);
    if (!parsed.success) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "No-op completion evidence is malformed: " + parsed.error.slice(0, 300);
      task.reconciliation_warning = task.blocked_reason;
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    const evidence = parsed.evidence;
    const issueNumber = Number(issueMatch[1]);
    if (evidence.task_id !== task.id || evidence.issue_number !== issueNumber ||
        evidence.task_attempt !== task.attempt_count) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "No-op completion evidence does not match the current task, issue and attempt.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    if (typeof getWorkflowRun !== "function" || typeof getWorkflowJobs !== "function") {
      throw new Error("Exact workflow-run and job verification providers are required for no-op completion.");
    }
    const [run, jobs] = await Promise.all([
      getWorkflowRun(evidence.run_id),
      getWorkflowJobs(evidence.run_id),
    ]);
    if (run && run.status !== "completed") {
      task.reconciliation_warning = "No-op completion workflow is still running; reconciliation will retry after the exact run completes.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    const expectedRun = run && run.id === evidence.run_id &&
      run.name === "AI Agent Team" &&
      run.path === ".github/workflows/ai-agent-team.yml" &&
      run.head_branch === "main" &&
      run.head_sha === evidence.base_sha &&
      run.run_attempt === evidence.run_attempt &&
      ["workflow_dispatch", "issues"].includes(run.event) &&
      run.status === "completed" && run.conclusion === "success";
    const requiredJobs = [
      "Generate proposed patch (secret-isolated)",
      "Validate no-op completion (secret-isolated)",
      "Publish verified no-op completion",
    ];
    const jobsPassed = Array.isArray(jobs) && requiredJobs.every((name) => {
      const job = jobs.find((item) => item?.name === name);
      return job && job.status === "completed" && job.conclusion === "success" &&
        (job.run_attempt === undefined || job.run_attempt === evidence.run_attempt);
    });
    if (expectedRun && Array.isArray(jobs) &&
        jobs.some((job) => job?.name === "Publish verified no-op completion" && job.status !== "completed")) {
      task.reconciliation_warning = "No-op completion publisher has not finished; reconciliation will retry after the workflow completes.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    if (!expectedRun || !jobsPassed) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "No-op completion workflow provenance or required job evidence did not pass exact run/SHA/attempt verification.";
      task.reconciliation_warning = task.blocked_reason;
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    const runCreatedAt = Date.parse(run.created_at || "");
    if (!Number.isFinite(runCreatedAt) || (Number.isFinite(taskStartedAt) && runCreatedAt < taskStartedAt)) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "No-op workflow run predates the current task attempt or has no valid creation timestamp.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    task.status = "completed";
    task.completion_version = 3;
    task.no_op_evidence = evidence;
    task.commit_sha = evidence.base_sha;
    task.completed_at = new Date(now).toISOString();
    task.evidence = "Verified no-op completion on " + evidence.base_sha + " in workflow run " + evidence.run_id + " attempt " + evidence.run_attempt + ".";
    task.retry_after = null;
    delete task.release_evidence;
    delete task.release_evidence_pending;
    delete task.pr_url;
    delete task.blocked_reason;
    delete task.reconciliation_warning;
    task.last_noop_comment_id = comment.id;
    task.checkpoint = preserveCheckpoint(task.checkpoint, "Existing implementation verified by independent QA and Security, deterministic build/tests and exact successful workflow provenance; no source changes were required.");
    task.updated_at = new Date(now).toISOString();
    return changed + 1;
  }
  const failureComment = failureIndex > prIndex ? comments[failureIndex] : null;
  if (failureComment) {
    const failureCommentId = failureComment.id;
    const failureCreatedAt = Date.parse(failureComment.created_at || "");
    const taskStartedAt = Date.parse(task.started_at || task.updated_at || task.created_at || "");
    if (!Number.isSafeInteger(failureCommentId) || failureCommentId < 1 || !Number.isFinite(failureCreatedAt)) {
      task.reconciliation_warning = "Ignored failure checkpoint without a valid GitHub comment ID and creation timestamp.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    if (task.last_failure_comment_id === failureCommentId) return changed;
    if (!Number.isFinite(taskStartedAt)) {
      task.reconciliation_warning = "Ignored failure checkpoint because the current attempt has no valid start timestamp.";
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    if (failureCreatedAt <= taskStartedAt) {
      task.last_failure_comment_id = failureCommentId;
      task.updated_at = new Date(now).toISOString();
      return changed + 1;
    }
    task.last_failure_comment_id = failureCommentId;
    const encoded = failureComment.body.match(/<!-- agent-task-failure:([A-Za-z0-9+/=]+) -->/)?.[1];
    let failure;
    try { failure = JSON.parse(Buffer.from(encoded || "", "base64").toString("utf8")); }
    catch { failure = { kind: "unknown_error", retry_after: null, message: "Invalid failure checkpoint payload." }; }
    const kind = String(failure.kind || "unknown_error");
    const updatedAt = new Date(now).toISOString();
    task.last_error = String(failure.message || kind).slice(0, 1000);
    task.failure_kind = kind;
    task.checkpoint = preserveCheckpoint(task.checkpoint, "Agent failure classified as " + kind + "; no paid fallback was attempted.");
    if (["daily_quota", "monthly_quota"].includes(kind) && failure.retry_after && Date.parse(failure.retry_after) > now) {
      task.status = "retry_wait";
      task.retry_after = new Date(failure.retry_after).toISOString();
      task.attempt_count = Math.max(0, (task.attempt_count ?? 1) - 1);
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Quota deferral does not consume the implementation retry budget.");
    } else if (kind === "validation_error") {
      if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Maximum automatic attempts reached after validation failure: " + task.last_error;
      } else {
        const requestedRetryAt = Date.parse(failure.retry_after);
        task.status = "retry_wait";
        task.retry_after = Number.isFinite(requestedRetryAt) && requestedRetryAt > now
          ? new Date(requestedRetryAt).toISOString()
          : new Date(now + 6 * 3600_000).toISOString();
        task.checkpoint = preserveCheckpoint(task.checkpoint, "Validation failure is scheduled for a bounded retry after QA or deterministic validation evidence is corrected.");
      }
    } else if (kind === "publish_error" || kind === "github_permissions") {
      task.status = "retry_wait";
      task.retry_after = new Date(now + 24 * 3600_000).toISOString();
      task.attempt_count = Math.max(0, (task.attempt_count ?? 1) - 1);
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Publication failure does not consume an implementation attempt; retry is deferred for Owner review.");
    } else if (["rate_limit", "transient_error", "unknown_error"].includes(kind)) {
      if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Maximum automatic attempts reached after " + kind + ".";
      } else {
        const hours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count ?? 1));
        task.status = "retry_wait";
        const providerRetryAt = Date.parse(failure.retry_after);
        task.retry_after = Number.isFinite(providerRetryAt)
          ? new Date(Math.max(providerRetryAt, now)).toISOString()
          : new Date(now + hours * 3600_000).toISOString();
      }
    } else if (kind === "agent_output_error" ||
        (kind === "provider_error" && /developer output must contain 1-5 files and a notes array/i.test(task.last_error))) {
      if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Maximum automatic attempts reached after repeated Agent output-contract failures: " + task.last_error;
      } else {
        const retryAt = failure.retry_after && Date.parse(failure.retry_after) > now
          ? Date.parse(failure.retry_after)
          : now + 15 * 60_000;
        task.status = "retry_wait";
        task.retry_after = new Date(retryAt).toISOString();
        task.checkpoint = preserveCheckpoint(task.checkpoint, "Agent output-contract failure is scheduled for one bounded retry after the structured-output contract is corrected.");
      }
    } else {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "Non-retryable provider failure: " + task.last_error;
    }
    task.updated_at = updatedAt;
    changed++;
    return changed;
  }
  const prComment = [...comments].reverse().find((comment) =>
    isTrustedMarker(comment, /validated pull request:/i)
  );
  if (!prComment) return changed;
  const prMatch = prComment.body.match(/https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)/i);
  if (!prMatch) return changed;
  const prUrl = prMatch[0];
  const pr = await getPullRequest(Number(prMatch[1]));
  const updatedAt = new Date(now).toISOString();
  if (pr.merged === true && pr.base?.ref === "main") {
    if (typeof getWorkflowRuns !== "function" || typeof getPullRequestFiles !== "function" || typeof getDeploymentWorkflowSteps !== "function") {
      throw new Error("Release evidence providers are required before a merged task can be completed.");
    }
    const prHeadSha = pr.head?.sha || pr.head_sha;
    if (typeof prHeadSha !== "string" || !prHeadSha || typeof pr.merge_commit_sha !== "string" || !pr.merge_commit_sha) {
      throw new Error("Merged PR is missing its exact head or merge commit SHA.");
    }
    const [prWorkflowRuns, mainWorkflowRuns, deploymentWorkflowRuns, changedFiles] = await Promise.all([
      getWorkflowRuns(prHeadSha, "pull_request"),
      getWorkflowRuns(pr.merge_commit_sha, "push"),
      getWorkflowRuns(pr.merge_commit_sha, "workflow_dispatch"),
      getPullRequestFiles(Number(prMatch[1])),
    ]);
    const deploymentRun = deploymentWorkflowRuns
      .filter((run) => run?.name === "Build and deploy to Cloudflare Workers" &&
        run.path === ".github/workflows/deploy-cloudflare.yml" &&
        run.head_sha === pr.merge_commit_sha && run.event === "workflow_dispatch" && run.head_branch === "main")
      .sort((a, b) => (Date.parse(b.updated_at || b.created_at || "") || 0) - (Date.parse(a.updated_at || a.created_at || "") || 0))[0] || null;
    const deploymentWorkflowSteps = deploymentRun
      ? await getDeploymentWorkflowSteps(deploymentRun.id)
      : null;
    const release = evaluateReleaseEvidence({
      pullRequest: pr,
      prWorkflowRuns,
      mainWorkflowRuns,
      deploymentWorkflowRuns,
      deploymentWorkflowSteps,
      changedFiles,
    });
    task.pr_url = prUrl;
    task.commit_sha = pr.merge_commit_sha || prHeadSha;
    task.retry_after = null;
    if (!release.complete) {
      task.status = "awaiting_validation";
      delete task.completed_at;
      delete task.completion_version;
      delete task.release_evidence;
      delete task.evidence;
      task.release_evidence_pending = release.missing;
      task.checkpoint = preserveCheckpoint(task.checkpoint, "PR merged into main, but completion is blocked until all exact-SHA release evidence passes: " + release.missing.join("; "));
    } else {
      task.status = "completed";
      task.completion_version = 2;
      task.release_evidence = release.evidence;
      task.evidence = "Verified release evidence: " + JSON.stringify(release.evidence);
      task.completed_at = updatedAt;
      delete task.release_evidence_pending;
      task.checkpoint = preserveCheckpoint(task.checkpoint, "PR CI, main CI, production deployment and deployment health gates passed on their exact commit SHAs.");
    }
  } else if (pr.state === "open" && pr.base?.ref === "main") {
    task.status = "awaiting_validation";
    task.pr_url = prUrl;
    if (pr.head?.sha) task.commit_sha = pr.head.sha;
    else delete task.commit_sha;
    task.checkpoint = preserveCheckpoint(task.checkpoint, "Pull request is open; waiting for required checks and merge.");
  } else if (pr.state === "closed" && pr.merged !== true && pr.base?.ref === "main") {
    let closeEvents = null;
    let closeEventsError = "";
    try {
      if (typeof getPullRequestEvents !== "function") throw new Error("GitHub PR event lookup is unavailable.");
      closeEvents = await getPullRequestEvents(Number(prMatch[1]));
    } catch (error) {
      closeEventsError = String(error?.message || error).slice(0, 300);
    }
    const closeEvent = Array.isArray(closeEvents) ? [...closeEvents].reverse().find((event) => event?.event === "closed") : null;
    const closer = typeof closeEvent?.actor?.login === "string" ? closeEvent.actor.login : "";
    task.last_error = "Agent pull request was closed without merging: " + prUrl;
    if (closeEventsError || !repositoryOwner || !closer) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "Could not verify who closed the unmerged pull request; automatic retry is disabled pending owner review: " + prUrl + (closeEventsError ? " Event lookup error: " + closeEventsError : "");
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Closed PR actor could not be verified from GitHub issue events; task is blocked fail-closed.");
    } else if (closer.toLowerCase() === repositoryOwner.toLowerCase()) {
      task.status = "cancelled";
      task.retry_after = null;
      delete task.blocked_reason;
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Repository owner " + closer + " closed the unmerged PR; task was cancelled and will not be retried.");
    } else if (task.status === "retry_wait") {
      return changed;
    } else if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "Maximum automatic attempts reached after repeated unmerged pull requests: " + prUrl;
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Automatic retry limit reached; owner review is required before further work.");
    } else {
      const delayHours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count ?? 1));
      task.status = "retry_wait";
      task.retry_after = new Date(now + delayHours * 3600_000).toISOString();
      task.checkpoint = preserveCheckpoint(task.checkpoint, "Retry is scheduled after bounded backoff; existing task issue will be reused.");
    }
  } else {
    task.status = "blocked";
    task.blocked_reason = "PR evidence failed the main-branch merge policy: " + prUrl;
    task.checkpoint = preserveCheckpoint(task.checkpoint, "Manual review required; queue will not claim this task automatically.");
  }
  task.updated_at = updatedAt;
  changed++;
  return changed;
}

function githubCliErrorDetail(error) {
  const stderr = Buffer.isBuffer(error?.stderr)
    ? error.stderr.toString("utf8").trim()
    : String(error?.stderr || "").trim();
  return (stderr || error?.message || "Unknown GitHub CLI error").slice(0, 500);
}

export function isRetryableGitHubCliError(error) {
  const detail = githubCliErrorDetail(error);
  return /API rate limit exceeded|secondary rate limit|abuse detection|HTTP 429|HTTP 5(?:02|03|04)|(?:^|\D)5(?:02|03|04)(?:\D|$)|ETIMEDOUT|ECONNRESET|ECONNREFUSED|socket hang up|network timeout|TLS handshake timeout/i.test(detail);
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

export function runGhWithRetry(args, {
  execute = (commandArgs) => execFileSync("gh", commandArgs, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  }),
  sleep = sleepSync,
  maxAttempts = 4,
} = {}) {
  if (!Array.isArray(args) || !args.every((value) => typeof value === "string")) {
    throw new Error("GitHub CLI arguments must be an array of strings.");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new Error("GitHub CLI retry attempts must be between 1 and 5.");
  }
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return execute(args);
    } catch (error) {
      const retryable = isRetryableGitHubCliError(error);
      if (!retryable || attempt === maxAttempts) {
        throw new Error("GitHub CLI request failed after " + attempt + " attempt(s): " + githubCliErrorDetail(error), { cause: error });
      }
      const rateLimited = /rate limit|abuse detection|HTTP 429/i.test(githubCliErrorDetail(error));
      const delay = rateLimited
        ? Math.min(60000, 15000 * (2 ** (attempt - 1)))
        : Math.min(8000, 1000 * (2 ** (attempt - 1)));
      console.warn("Retryable GitHub API failure; retrying read-only request in " + delay + " ms (attempt " + attempt + "/" + maxAttempts + ").");
      sleep(delay);
    }
  }
  throw new Error("GitHub CLI retry loop exited unexpectedly.");
}

function ghJson(args) {
  return JSON.parse(runGhWithRetry(args));
}

const OWNER_TASK_ISSUES_JQ = '.[] | select(.body? | strings | contains("<!-- ai-agent-task -->")) | select(has("pull_request") | not) | {number, body: "<!-- ai-agent-task -->", user: {login: .user.login}} | tojson';

function ghText(args) {
  return runGhWithRetry(args);
}

export function listOwnerTaskIssues(repository, owner, runGh = ghText) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("Repository must be in owner/name format.");
  }
  if (typeof owner !== "string" || !owner.trim() || repository.split("/")[0].toLowerCase() !== owner.toLowerCase()) {
    throw new Error("Owner must match the repository owner.");
  }
  if (typeof runGh !== "function") throw new Error("GitHub API runner must be a function.");
  const repositoryOwner = repository.split("/")[0];
  const endpoint = "repos/" + repository + "/issues?state=all&creator=" + encodeURIComponent(repositoryOwner) + "&per_page=100";
  const output = runGh(["api", "--paginate", "--jq", OWNER_TASK_ISSUES_JQ, endpoint]);
  let issues;
  if (Array.isArray(output)) {
    issues = output;
  } else if (typeof output === "string") {
    issues = output.trim()
      ? output.trim().split(/\r?\n/).map((line) => JSON.parse(line))
      : [];
  } else {
    throw new Error("Projected owner task issue response was not text or an array.");
  }
  const validIssues = issues.every((issue) =>
    issue &&
    Number.isSafeInteger(issue.number) &&
    issue.number > 0 &&
    typeof issue.body === "string" &&
    issue.body.includes("<!-- ai-agent-task -->") &&
    typeof issue.user?.login === "string" &&
    issue.user.login.toLowerCase() === owner.toLowerCase()
  );
  if (!validIssues) {
    throw new Error("Projected owner task issue response contained invalid metadata.");
  }
  return issues;
}

function ghPaginatedArray(args, field) {
  const pages = ghJson(["api", "--paginate", "--slurp", ...args]);
  if (!Array.isArray(pages)) throw new Error("GitHub paginated API response was not an array.");
  return pages.flatMap((page) => {
    const value = field ? page?.[field] : page;
    if (!Array.isArray(value)) throw new Error("GitHub paginated API response did not contain an array.");
    return value;
  });
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !process.env.GH_TOKEN) throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required.");
  const queue = JSON.parse(await fs.readFile(QUEUE_PATH, "utf8"));
  const roadmapMarkdown = await fs.readFile(path.join(ROOT, ".github/agents/ROADMAP.md"), "utf8");
  const result = await reconcileQueue(queue, {
    roadmapMarkdown,
    getOwnerIssues: () => listOwnerTaskIssues(repo, repo.split("/")[0]),
    getIssueComments: (number) => ghPaginatedArray(["repos/" + repo + "/issues/" + number + "/comments?per_page=100"]),
    getPullRequest: (number) => ghJson(["api", "repos/" + repo + "/pulls/" + number]),
    getPullRequestEvents: (number) => ghPaginatedArray(["repos/" + repo + "/issues/" + number + "/events?per_page=100"]),
    repositoryOwner: repo.split("/")[0],
    getWorkflowRuns: (sha, event) => ghPaginatedArray([
      "repos/" + repo + "/actions/runs?head_sha=" + encodeURIComponent(sha) + "&event=" + encodeURIComponent(event) + "&per_page=100"
    ], "workflow_runs"),
    getPullRequestFiles: (number) => ghPaginatedArray([
      "repos/" + repo + "/pulls/" + number + "/files?per_page=100"
    ]).map((file) => file.filename),
    getDeploymentWorkflowSteps: async (runId) => {
      const jobs = ghPaginatedArray([
        "repos/" + repo + "/actions/runs/" + runId + "/jobs?per_page=100"
      ], "jobs");
      return {
        run_id: runId,
        steps: jobs.flatMap((job) => Array.isArray(job.steps) ? job.steps : []),
      };
    },
    getWorkflowRun: (runId) => ghJson(["api", "repos/" + repo + "/actions/runs/" + runId]),
    getWorkflowJobs: (runId) => ghPaginatedArray([
      "repos/" + repo + "/actions/runs/" + runId + "/jobs?per_page=100"
    ], "jobs"),
    getMaintenanceEvidence: async () => {
      if (process.env.MAINTENANCE_EVIDENCE_PATH) {
        const raw = await fs.readFile(process.env.MAINTENANCE_EVIDENCE_PATH, "utf8");
        if (Buffer.byteLength(raw, "utf8") > 1024 * 1024) throw new Error("Maintenance evidence snapshot exceeds the 1 MiB artifact limit.");
        const evidence = JSON.parse(raw);
        if (!evidence || evidence.schema_version !== 1) throw new Error("Maintenance evidence snapshot schema is invalid.");
        return evidence;
      }
      let lockText;
      try {
        lockText = await fs.readFile(path.join(ROOT, "package-lock.json"), "utf8");
      } catch {
        lockText = await fs.readFile(path.join(ROOT, "bun.lock"), "utf8");
      }
      return collectMaintenanceEvidenceFromGitHub({
        repository: repo,
        lockText,
      });
    },
  });
  if (result.changed) {
    const statePath = path.join(ROOT, ".github/agents/state.json");
    const state = JSON.parse(await fs.readFile(statePath, "utf8"));
    if (state.active_task && !result.queue.tasks.some((task) => task.id === state.active_task && task.status === "in_progress")) {
      state.active_task = null;
      state.status = "queued";
    }
    state.last_checkpoint = {
      at: new Date().toISOString(),
      summary: "Queue reconciliation updated task or Chief proposal evidence.",
    };
    await writeQueueStatePair(QUEUE_PATH, result.queue, statePath, state);
  }
  for (const warning of result.warnings || []) console.warn(warning);
  console.log(JSON.stringify({ reconciled: result.changed, warnings: (result.warnings || []).length }));
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
