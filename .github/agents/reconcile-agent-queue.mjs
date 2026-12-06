import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mergeGoalPlanIntoQueue } from "./goal-plan-queue.mjs";
import { reconcileChiefProposalReview } from "./chief-proposal-queue.mjs";
import { collectMaintenanceEvidenceFromGitHub } from "./collect-maintenance-evidence.mjs";
import { writeQueueStatePair } from "./queue-state-persistence.mjs";
import { evaluateReleaseEvidence } from "./release-evidence.mjs";

const ROOT = process.cwd();
const QUEUE_PATH = path.join(ROOT, ".github/agents/tasks.json");
const MAX_ATTEMPTS = 4;

export const TRUSTED_AGENT_LOGIN = "github-actions[bot]";

export function isTrustedAgentComment(comment) {
  return comment?.user?.login === TRUSTED_AGENT_LOGIN && comment?.user?.type === "Bot";
}

function decodeGoalPlanComment(comment) {
  const match = typeof comment?.body === "string"
    ? comment.body.match(/<!-- agent-goal-plan-v1:([A-Za-z0-9+/=]+) -->/)
    : null;
  if (!match) throw new Error("Goal-plan checkpoint marker is missing.");
  const encoded = match[1];
  if (encoded.length > 54616) throw new Error("Goal-plan checkpoint exceeds the 40 KB limit.");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > 40000 || bytes.toString("base64") !== encoded) {
    throw new Error("Goal-plan checkpoint encoding is invalid or exceeds the 40 KB limit.");
  }
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("Goal-plan checkpoint payload is not valid JSON.");
  }
}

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
      isTrustedMarker(comment, /<!-- agent-goal-plan-v1:[A-Za-z0-9+/=]+ -->/)
    );
    for (const comment of planComments) {
      try {
        const plan = decodeGoalPlanComment(comment);
        const merged = mergeGoalPlanIntoQueue(nextQueue, plan, { now });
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

export async function reconcileQueue(queue, { getIssueComments, getOwnerIssues, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, getMaintenanceEvidence, roadmapMarkdown = "", now = Date.now() }) {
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
      changed += await reconcileTask(queue, task, { getIssueComments, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, roadmapMarkdown, maintenanceEvidence, now });
    } catch (error) {
      task.reconciliation_warning = String(error?.message || error).slice(0, 500);
      task.updated_at = new Date(now).toISOString();
      changed++;
    }
  }
  if (changed) queue.updated_at = new Date(now).toISOString();
  return { queue, changed, warnings: standaloneImport.warnings };
}

async function reconcileTask(queue, task, { getIssueComments, getPullRequest, getPullRequestEvents, repositoryOwner, getWorkflowRuns, getPullRequestFiles, getDeploymentWorkflowSteps, roadmapMarkdown, maintenanceEvidence, now }) {
  let changed = 0;
  const issueMatch = task.issue_url.match(/\/issues\/(\d+)(?:$|[?#])/);
  if (!issueMatch) return 0;
  const comments = await getIssueComments(Number(issueMatch[1]));
  const goalPlanComments = comments.filter((comment) =>
    isTrustedMarker(comment, /<!-- agent-goal-plan-v1:[A-Za-z0-9+/=]+ -->/)
  );
  for (const comment of goalPlanComments) {
    const encodedPlan = comment.body.match(/<!-- agent-goal-plan-v1:([A-Za-z0-9+/=]+) -->/)?.[1];
    let plan;
    try {
      plan = JSON.parse(Buffer.from(encodedPlan || "", "base64").toString("utf8"));
    } catch {
      task.reconciliation_warning = "Ignored malformed goal-plan checkpoint on issue #" + issueMatch[1] + ".";
      task.updated_at = new Date(now).toISOString();
      changed++;
      continue;
    }
    const mergedPlan = mergeGoalPlanIntoQueue(queue, plan, { now });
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
    } else if (["rate_limit", "transient_error", "unknown_error"].includes(kind)) {
      if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Maximum automatic attempts reached after " + kind + ".";
      } else {
        const hours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count ?? 1));
        task.status = "retry_wait";
        task.retry_after = failure.retry_after && Date.parse(failure.retry_after) > now
          ? new Date(failure.retry_after).toISOString()
          : new Date(now + hours * 3600_000).toISOString();
      }
    } else if (kind === "agent_output_error") {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "Agent output was empty or exceeded the five-file limit; revise or split the task before retrying: " + task.last_error;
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
    const [prWorkflowRuns, mainWorkflowRuns, changedFiles] = await Promise.all([
      getWorkflowRuns(prHeadSha, "pull_request"),
      getWorkflowRuns(pr.merge_commit_sha, "push"),
      getPullRequestFiles(Number(prMatch[1])),
    ]);
    const deploymentWorkflowRuns = mainWorkflowRuns;
    const deploymentRun = deploymentWorkflowRuns
      .filter((run) => run?.name === "Build and deploy to Cloudflare Workers" &&
        run.head_sha === pr.merge_commit_sha && run.event === "push" && run.head_branch === "main")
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
  return /API rate limit exceeded|secondary rate limit|abuse detection|HTTP 429|HTTP 5(?:02|03|04)|(?:^|\\D)5(?:02|03|04)(?:\\D|$)|ETIMEDOUT|ECONNRESET|ECONNREFUSED|socket hang up|network timeout|TLS handshake timeout/i.test(detail);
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
        ? Math.min(30000, 5000 * (2 ** (attempt - 1)))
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
    getMaintenanceEvidence: async () => {
      if (process.env.MAINTENANCE_EVIDENCE_PATH) {
        const raw = await fs.readFile(process.env.MAINTENANCE_EVIDENCE_PATH, "utf8");
        if (Buffer.byteLength(raw, "utf8") > 1024 * 1024) throw new Error("Maintenance evidence snapshot exceeds the 1 MiB artifact limit.");
        const evidence = JSON.parse(raw);
        if (!evidence || evidence.schema_version !== 1) throw new Error("Maintenance evidence snapshot schema is invalid.");
        return evidence;
      }
      return collectMaintenanceEvidenceFromGitHub({
        repository: repo,
        lockText: await fs.readFile(path.join(ROOT, "bun.lock"), "utf8"),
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
