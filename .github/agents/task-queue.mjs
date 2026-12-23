import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { validateNoOpEvidence } from "./no-op-evidence.mjs";
import { recoverQueueStatePair, writeQueueStatePair } from "./queue-state-persistence.mjs";

const ROOT = process.cwd();
const QUEUE_PATH = path.join(ROOT, ".github/agents/tasks.json");
const STATE_PATH = path.join(ROOT, ".github/agents/state.json");
const LOCK_PATH = path.join(ROOT, ".github/agents/.task-queue.lock");
const MAX_ATTEMPTS = 4;
const STALE_MINUTES = 90;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return structuredClone(fallback); throw error; }
}
async function acquireLock() {
  await fs.mkdir(path.dirname(LOCK_PATH), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fs.open(LOCK_PATH, "wx", 0o600);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let stat;
      try { stat = await fs.stat(LOCK_PATH); }
      catch (statError) { if (statError.code === "ENOENT") continue; throw statError; }
      const staleAfterMs = 120 * 60_000;
      if (Date.now() - stat.mtimeMs <= staleAfterMs) {
        throw new Error("Task queue is locked by another run; retry later.");
      }
      const quarantine = LOCK_PATH + ".stale." + process.pid + "." + Date.now();
      try {
        await fs.rename(LOCK_PATH, quarantine);
        await fs.rm(quarantine, { force: true });
      } catch (renameError) {
        if (renameError.code !== "ENOENT") throw renameError;
      }
    }
  }
  return fs.open(LOCK_PATH, "wx", 0o600);
}
async function withLock(fn) {
  let handle;
  let acquired = false;
  let operationError;
  try {
    handle = await acquireLock();
    acquired = true;
    await handle.writeFile(JSON.stringify({ pid: process.pid, started_at: new Date().toISOString() }));
    await recoverQueueStatePair(QUEUE_PATH, STATE_PATH);
    return await fn();
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    const cleanupErrors = [];
    if (handle) {
      try {
        await handle.close();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (acquired) {
      try {
        await fs.rm(LOCK_PATH, { force: true });
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length) {
      if (operationError) throw new AggregateError([operationError, ...cleanupErrors], "Queue operation failed and lock cleanup was incomplete.");
      throw new AggregateError(cleanupErrors, "Queue lock cleanup failed.");
    }
  }
}
export function validateTaskQueue(queue) {
  if (!queue || typeof queue !== "object" || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Invalid task queue schema.");
  if (queue.updated_at !== undefined && !Number.isFinite(Date.parse(queue.updated_at))) throw new Error("Invalid queue updated_at timestamp.");
  const ids = new Set();
  const statuses = ["queued", "in_progress", "retry_wait", "awaiting_validation", "blocked", "completed", "cancelled"];
  const requiredStrings = ["title", "description", "checkpoint"];
  for (const task of queue.tasks) {
    if (!task || typeof task !== "object" || typeof task.id !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(task.id)) throw new Error("Invalid task id.");
    if (ids.has(task.id)) throw new Error("Duplicate task id: " + task.id);
    ids.add(task.id);
    for (const field of requiredStrings) if (typeof task[field] !== "string" || !task[field].trim()) throw new Error("Invalid " + field + " for " + task.id);
    if (!statuses.includes(task.status)) throw new Error("Invalid status for " + task.id);
    if (!Number.isFinite(task.priority)) throw new Error("Invalid priority for " + task.id);
    if (!Number.isInteger(task.attempt_count) || task.attempt_count < 0) throw new Error("Invalid attempt_count for " + task.id);
    if (typeof task.created_at !== "string" || !Number.isFinite(Date.parse(task.created_at))) throw new Error("Invalid created_at for " + task.id);
    if (task.retry_after !== null && (typeof task.retry_after !== "string" || !Number.isFinite(Date.parse(task.retry_after)))) throw new Error("Invalid retry_after for " + task.id);
    if (!Array.isArray(task.dependencies) || task.dependencies.some((dep) => typeof dep !== "string" || !dep.trim())) throw new Error("Invalid dependencies for " + task.id);
    if (!Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length === 0 || task.acceptance_criteria.some((item) => typeof item !== "string" || !item.trim())) throw new Error("Invalid acceptance_criteria for " + task.id);
    if (task.estimated_files !== undefined && (!Number.isInteger(task.estimated_files) || task.estimated_files < 1 || task.estimated_files > 5)) throw new Error("Invalid estimated_files for " + task.id + "; expected an integer from 1 to 5.");
    if (task.definition_of_done !== undefined && (!Array.isArray(task.definition_of_done) || task.definition_of_done.length < 1 || task.definition_of_done.length > 8 || task.definition_of_done.some((item) => typeof item !== "string" || !item.trim()))) throw new Error("Invalid definition_of_done for " + task.id + "; expected 1 to 8 non-empty checks.");
    if ((task.source_proposal_id !== undefined) && task.definition_of_done === undefined) throw new Error("Missing definition_of_done for planned task " + task.id + ".");
    for (const field of ["issue_url", "pr_url", "commit_sha", "evidence", "blocked_reason", "last_error", "claimed_by", "goal_id", "goal_title", "goal_outcome", "risk", "source_proposal_id", "source_task_id", "source_evidence_id", "signal_type", "maintenance_signal_key"]) {
      if (task[field] !== undefined && (typeof task[field] !== "string" || !task[field].trim())) throw new Error("Invalid " + field + " for " + task.id);
    }
    if (task.goal_id !== undefined && !/^[a-z0-9][a-z0-9-]{2,63}$/.test(task.goal_id)) throw new Error("Invalid goal_id for " + task.id);
    if (task.last_failure_comment_id !== undefined && (!Number.isSafeInteger(task.last_failure_comment_id) || task.last_failure_comment_id < 1)) throw new Error("Invalid last_failure_comment_id for " + task.id);
    if (task.last_noop_comment_id !== undefined && (!Number.isSafeInteger(task.last_noop_comment_id) || task.last_noop_comment_id < 1)) throw new Error("Invalid last_noop_comment_id for " + task.id);
    for (const field of ["completed_at", "started_at", "updated_at"]) {
      if (task[field] !== undefined && (typeof task[field] !== "string" || !Number.isFinite(Date.parse(task[field])))) throw new Error("Invalid " + field + " for " + task.id);
    }
    if (task.release_evidence_pending !== undefined &&
        (!Array.isArray(task.release_evidence_pending) || task.release_evidence_pending.some((item) => typeof item !== "string" || !item.trim()))) {
      throw new Error("Invalid release_evidence_pending for " + task.id);
    }
    if (task.completion_version !== undefined && ![2, 3].includes(task.completion_version)) {
      throw new Error("Invalid completion_version for " + task.id);
    }
    if (task.status === "completed" && task.issue_url) {
      if (task.completion_version === 2) {
        const evidence = task.release_evidence;
        if (!evidence || evidence.schema_version !== 1 ||
            typeof evidence.pr_head_sha !== "string" || !evidence.pr_head_sha.trim() ||
            typeof evidence.merge_commit_sha !== "string" || !evidence.merge_commit_sha.trim() ||
            !evidence.pr_workflows || typeof evidence.pr_workflows !== "object" || Array.isArray(evidence.pr_workflows) ||
            Object.keys(evidence.pr_workflows).length < 2 ||
            !Object.hasOwn(evidence.pr_workflows, "CI") || !Object.hasOwn(evidence.pr_workflows, "Browser E2E") ||
            evidence.merge_commit_sha !== task.commit_sha ||
            !Number.isSafeInteger(evidence.main_ci_run_id) || evidence.main_ci_run_id < 1 ||
            !Number.isSafeInteger(evidence.deployment_run_id) || evidence.deployment_run_id < 1 ||
            evidence.deployment_conclusion !== "success" ||
            !evidence.deployment_health_steps ||
            !Number.isSafeInteger(evidence.deployment_health_steps.worker_health?.number) ||
            evidence.deployment_health_steps.worker_health.number < 1 ||
            evidence.deployment_health_steps.worker_health.conclusion !== "success" ||
            !Number.isSafeInteger(evidence.deployment_health_steps.homepage_smoke?.number) ||
            evidence.deployment_health_steps.homepage_smoke.number < 1 ||
            evidence.deployment_health_steps.homepage_smoke.conclusion !== "success") {
          throw new Error("Completed task " + task.id + " is missing verified release evidence.");
        }
        for (const [name, run] of Object.entries(evidence.pr_workflows)) {
          if (!name || !run || !Number.isSafeInteger(run.run_id) || run.run_id < 1 ||
              run.head_sha !== evidence.pr_head_sha || !Number.isSafeInteger(run.run_number) || run.run_number < 1) {
            throw new Error("Invalid PR workflow release evidence for " + task.id);
          }
        }
      } else if (task.completion_version === 3) {
        const evidence = task.no_op_evidence;
        let issueNumber = null;
        try {
          const parsed = new URL(task.issue_url);
          const segments = parsed.pathname.split("/");
          const match = segments.length === 5 && segments[1] && segments[2] && segments[3] === "issues" && /^[1-9][0-9]*$/.test(segments[4])
            ? [parsed.pathname, segments[4]]
            : null;
          if (parsed.protocol === "https:" && parsed.hostname === "github.com" && !parsed.search && !parsed.hash && match) issueNumber = Number(match[1]);
        } catch {
          issueNumber = null;
        }
        try {
          validateNoOpEvidence(evidence, { requireValidation: true });
        } catch (error) {
          throw new Error("Completed no-op task " + task.id + " has invalid evidence: " + String(error?.message || error));
        }
        if (evidence.task_id !== task.id || evidence.issue_number !== issueNumber ||
            evidence.base_sha !== task.commit_sha || evidence.task_attempt !== task.attempt_count ||
            task.release_evidence !== undefined) {
          throw new Error("Completed no-op task " + task.id + " has mismatched task, issue, commit or attempt evidence.");
        }
      } else {
        throw new Error("Completed task " + task.id + " is missing verified release evidence.");
      }
    }
  }
  for (const task of queue.tasks) {
    const dependencies = new Set();
    for (const dep of task.dependencies) {
      if (typeof dep !== "string" || !ids.has(dep)) throw new Error("Unknown or invalid dependency " + String(dep) + " for " + task.id);
      if (dep === task.id) throw new Error("Task cannot depend on itself: " + task.id);
      if (dependencies.has(dep)) throw new Error("Duplicate dependency " + dep + " for " + task.id);
      dependencies.add(dep);
    }
  }
  const byId = new Map(queue.tasks.map((task) => [task.id, task]));
  const visiting = new Set();
  const visited = new Set();
  function visit(id, trail = []) {
    if (visiting.has(id)) throw new Error("Dependency cycle detected: " + [...trail, id].join(" -> "));
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id).dependencies) visit(dependency, [...trail, id]);
    visiting.delete(id);
    visited.add(id);
  }
  for (const task of queue.tasks) visit(task.id);
}
async function load() {
  const queue = await readJson(QUEUE_PATH, { schema_version: 1, updated_at: new Date().toISOString(), tasks: [] });
  validateTaskQueue(queue);
  return queue;
}
async function savePair(queue, patch = {}) {
  const now = new Date().toISOString();
  queue.updated_at = now;
  const state = await readJson(STATE_PATH, { schema_version: 1 });
  Object.assign(state, patch);
  state.last_checkpoint = { at: now, summary: patch.checkpoint_summary || "Task queue state updated." };
  delete state.checkpoint_summary;
  await writeQueueStatePair(QUEUE_PATH, queue, STATE_PATH, state);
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
function ready(task, queue, now) {
  if (!["queued", "retry_wait"].includes(task.status)) return false;
  if (task.retry_after && Date.parse(task.retry_after) > now) return false;
  return task.dependencies.every((id) => queue.tasks.find((item) => item.id === id)?.status === "completed");
}
async function claim() {
  return withLock(async () => {
    const queue = await load();
    const now = Date.now();
    const candidate = queue.tasks
      .filter((task) => ready(task, queue, now))
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || String(a.created_at).localeCompare(String(b.created_at)))[0];
    if (!candidate) {
      console.log(JSON.stringify({ claimed: false, reason: "No task is currently ready." }));
      return;
    }
    candidate.status = "in_progress";
    candidate.attempt_count = (candidate.attempt_count ?? 0) + 1;
    candidate.started_at = new Date(now).toISOString();
    candidate.updated_at = candidate.started_at;
    candidate.claimed_by = process.env.GITHUB_RUN_ID ? "github-actions:" + process.env.GITHUB_RUN_ID : "local:" + process.pid;
    candidate.checkpoint = candidate.checkpoint || "Task claimed; implementation not yet started.";
    await savePair(queue, { active_task: candidate.id, status: "executing", checkpoint_summary: "Claimed task " + candidate.id + "." });
    console.log(JSON.stringify({ claimed: true, task: candidate }));
  });
}
async function transition(id, status, details = {}) {
  if (!id) throw new Error("Task id is required.");
  if (status === "completed") {
    throw new Error("Direct task completion is disabled; only verified release reconciliation may complete a task.");
  }
  return withLock(async () => {
    const queue = await load();
    const task = queue.tasks.find((item) => item.id === id);
    if (!task) throw new Error("Task not found: " + id);
    if (task.status !== "in_progress" && task.status !== "awaiting_validation") throw new Error("Task is not active: " + task.status);
    const now = new Date();
    task.status = status;
    task.updated_at = now.toISOString();
    task.checkpoint = preserveCheckpoint(task.checkpoint, details.checkpoint);
    if (status === "retry_wait") {
      const delayHours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count ?? 1));
      task.retry_after = new Date(now.getTime() + delayHours * 3600_000).toISOString();
      task.last_error = String(details.error || "Task did not complete.").slice(0, 1000);
      if ((task.attempt_count ?? 0) >= MAX_ATTEMPTS) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Maximum automatic attempts reached: " + task.last_error;
      }
    } else if (status === "awaiting_validation") {
      if (details.pr_url) task.pr_url = details.pr_url;
      else delete task.pr_url;
      if (details.commit_sha) task.commit_sha = details.commit_sha;
      else delete task.commit_sha;
    }
    await savePair(queue, { active_task: null, status: "queued", checkpoint_summary: "Task " + id + " transitioned to " + task.status + "." });
    console.log(JSON.stringify({ id, status: task.status, retry_after: task.retry_after || null }));
  });
}
async function releaseUnstarted(id, runId, reason) {
  if (!id) throw new Error("Task id is required.");
  if (!/^[1-9][0-9]*$/.test(String(runId || ""))) throw new Error("A positive expected run ID is required.");
  return withLock(async () => {
    const queue = await load();
    const task = queue.tasks.find((item) => item.id === id);
    if (!task) throw new Error("Task not found: " + id);
    if (!["in_progress", "retry_wait", "blocked"].includes(task.status)) throw new Error("Only an active, retry-wait or verified blocked task can be released.");
    if (task.claimed_by !== "github-actions:" + runId) throw new Error("Task claim does not match the verified prior workflow run.");
    if (!Number.isInteger(task.attempt_count) || task.attempt_count < 1) throw new Error("Task has no implementation attempt to release.");
    if (task.pr_url || task.commit_sha || task.evidence || task.completed_at || task.release_evidence || task.no_op_evidence) {
      throw new Error("Task has implementation or release evidence; refusing to release it as unstarted.");
    }
    const now = new Date().toISOString();
    task.status = "queued";
    task.attempt_count -= 1;
    task.updated_at = now;
    delete task.started_at;
    delete task.claimed_by;
    task.retry_after = null;
    delete task.last_error;
    delete task.failure_kind;
    delete task.blocked_reason;
    task.checkpoint = preserveCheckpoint(
      task.checkpoint,
      String(reason || "Recovery: prior Agent Team run ended before patch generation; implementation attempt was not consumed."),
    );
    await savePair(queue, {
      active_task: null,
      status: "queued",
      checkpoint_summary: "Released unstarted task " + id + " without consuming an implementation attempt.",
    });
    console.log(JSON.stringify({ id, status: task.status, attempt_count: task.attempt_count, released: true }));
  });
}
async function recoverFailedRun(id, runId, completedAt, reason) {
  if (!id) throw new Error("Task id is required.");
  if (!/^[1-9][0-9]*$/.test(String(runId || ""))) throw new Error("A positive verified failed run ID is required.");
  const completedAtMs = Date.parse(String(completedAt || ""));
  if (!Number.isFinite(completedAtMs)) throw new Error("A valid failed run completion timestamp is required.");
  const failureReason = String(reason || "").trim();
  if (!failureReason) throw new Error("A verified failure reason is required.");
  const repository = process.env.GITHUB_REPOSITORY || "";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must be set to owner/name before failed-run recovery.");
  }

  return withLock(async () => {
    const queue = await load();
    const task = queue.tasks.find((item) => item.id === id);
    if (!task) throw new Error("Task not found: " + id);
    if (task.status !== "in_progress") throw new Error("Only an in-progress task can recover from a verified failed run.");
    if (task.claimed_by !== "github-actions:" + runId) {
      throw new Error("Task claim does not match the verified failed workflow run.");
    }
    if (!Number.isInteger(task.attempt_count) || task.attempt_count < 1) {
      throw new Error("Task has no consumed implementation attempt to recover.");
    }
    let issue;
    try { issue = new URL(task.issue_url); }
    catch { throw new Error("Failed-run recovery requires the task's canonical issue URL in this repository."); }
    const issueMatch = issue.pathname.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/[1-9][0-9]*$/);
    if (issue.protocol !== "https:" || issue.hostname !== "github.com" ||
        issue.username || issue.password || issue.search || issue.hash ||
        !issueMatch || issueMatch[1] + "/" + issueMatch[2] !== repository) {
      throw new Error("Failed-run recovery requires the task's canonical issue URL in this repository.");
    }
    const startedAt = Date.parse(task.started_at || task.updated_at || task.created_at || "");
    if (!Number.isFinite(startedAt) || completedAtMs < startedAt) {
      throw new Error("Failed run completion does not match the current task attempt timeline.");
    }
    if (task.pr_url || task.commit_sha || task.evidence || task.completed_at ||
        task.release_evidence || task.no_op_evidence || task.completion_version !== undefined) {
      throw new Error("Task has PR, implementation or release evidence; refusing failed-run recovery.");
    }

    const now = Date.now();
    task.last_error = failureReason.slice(0, 1000);
    task.failure_kind = "workflow_error";
    delete task.claimed_by;
    if (task.attempt_count >= MAX_ATTEMPTS) {
      task.status = "blocked";
      task.retry_after = null;
      task.blocked_reason = "Maximum automatic attempts reached after a verified Agent Team workflow failure: " + task.last_error;
      task.checkpoint = preserveCheckpoint(
        task.checkpoint,
        "Recovery: verified Agent Team run " + runId + " reached the automatic attempt limit; owner review is required.",
      );
    } else {
      const delayHours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count));
      task.status = "retry_wait";
      task.retry_after = new Date(completedAtMs + delayHours * 3600_000).toISOString();
      task.checkpoint = preserveCheckpoint(
        task.checkpoint,
        "Recovery: verified Agent Team run " + runId + " failed after generation and before PR publication; bounded retry scheduled from the run completion time.",
      );
    }
    task.updated_at = new Date(now).toISOString();
    await savePair(queue, {
      active_task: null,
      status: "queued",
      checkpoint_summary: "Recovered verified failed Agent Team run " + runId + " for task " + id + "; task status is " + task.status + ".",
    });
    console.log(JSON.stringify({
      id,
      status: task.status,
      retry_after: task.retry_after,
      attempt_count: task.attempt_count,
      recovered_run_id: String(runId),
    }));
  });
}

async function linkIssue(id, rawUrl) {
  if (!id) throw new Error("Task id is required.");
  const repository = process.env.GITHUB_REPOSITORY || "";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must be set to owner/name before linking a task issue.");
  }
  let issueUrl;
  try {
    const parsed = new URL(String(rawUrl || ""));
    const match = parsed.pathname.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9][0-9]*)$/);
    if (parsed.protocol !== "https:" || parsed.hostname !== "github.com" ||
        parsed.username || parsed.password || parsed.search || parsed.hash ||
        !match || match[1] + "/" + match[2] !== repository) {
      throw new Error("Issue URL must be a canonical issue in the current repository.");
    }
    issueUrl = parsed.toString();
  } catch (error) {
    if (error.message.includes("canonical issue")) throw error;
    throw new Error("Issue URL is invalid: " + String(error.message || error));
  }

  return withLock(async () => {
    const queue = await load();
    const task = queue.tasks.find((item) => item.id === id);
    if (!task) throw new Error("Task not found: " + id);
    if (task.status !== "in_progress") throw new Error("Only an in-progress task can be linked to its dispatcher issue.");
    if (task.issue_url && task.issue_url !== issueUrl) {
      throw new Error("Task is already linked to a different issue; refusing to replace the durable issue reference.");
    }
    task.issue_url = issueUrl;
    task.updated_at = new Date().toISOString();
    task.checkpoint = preserveCheckpoint(
      task.checkpoint,
      "Dispatcher: linked to the durable task issue; implementation and validation are pending or continuing.",
    );
    await savePair(queue, {
      active_task: task.id,
      status: "executing",
      checkpoint_summary: "Linked task " + id + " to its durable issue.",
    });
    console.log(JSON.stringify({ id, issue_url: issueUrl, linked: true }));
  });
}

async function recoverStale() {
  return withLock(async () => {
    const queue = await load();
    const now = Date.now();
    const cutoff = now - STALE_MINUTES * 60_000;
    const recoveredIds = [];
    for (const task of queue.tasks) {
      const lastActivity = Date.parse(task.updated_at || task.started_at || "");
      if (task.status !== "in_progress" || !Number.isFinite(lastActivity) || lastActivity >= cutoff) continue;

      const attempts = task.attempt_count ?? 0;
      const hasImplementationEvidence = Boolean(
        task.pr_url || task.commit_sha || task.evidence || task.completed_at ||
        task.release_evidence || task.no_op_evidence || task.completion_version !== undefined
      );
      if (hasImplementationEvidence) {
        task.status = "blocked";
        task.retry_after = null;
        task.blocked_reason = "Stale in-progress task has implementation or release evidence; owner validation is required before retry.";
        task.checkpoint = preserveCheckpoint(
          task.checkpoint,
          "Recovery: stale task contains implementation evidence; automatic retry was withheld for owner validation.",
        );
      } else {
        task.status = attempts >= MAX_ATTEMPTS ? "blocked" : "retry_wait";
        if (task.status === "retry_wait") {
          const delayHours = Math.min(24 * 7, 2 ** Math.max(1, attempts));
          task.retry_after = new Date(now + delayHours * 3600_000).toISOString();
          task.checkpoint = preserveCheckpoint(task.checkpoint, "Recovery: interrupted work detected; retry is delayed by bounded exponential backoff.");
        } else {
          task.retry_after = null;
          task.blocked_reason = "Maximum automatic attempts reached after repeated runner interruption.";
          task.checkpoint = preserveCheckpoint(task.checkpoint, "Recovery: interrupted work reached the automatic attempt limit; owner review is required.");
        }
      }
      task.last_error = "Recovered stale in-progress task after runner interruption.";
      task.updated_at = new Date(now).toISOString();
      delete task.claimed_by;
      recoveredIds.push(task.id);
    }
    if (recoveredIds.length > 0) {
      const state = await readJson(STATE_PATH, { schema_version: 1 });
      const activeTask = recoveredIds.includes(state.active_task) ? null : state.active_task ?? null;
      await savePair(queue, {
        active_task: activeTask,
        status: activeTask ? state.status || "executing" : "queued",
        checkpoint_summary: "Recovered " + recoveredIds.length + " stale task(s).",
      });
    }
    console.log(JSON.stringify({ recovered: recoveredIds.length, task_ids: recoveredIds }));
  });
}
export function buildQueueDiagnostics(queue, now = Date.now()) {
  validateTaskQueue(queue);
  const byId = new Map(queue.tasks.map((task) => [task.id, task]));
  const candidates = queue.tasks
    .filter((task) => ["queued", "retry_wait"].includes(task.status))
    .map((task) => {
      const dependencies = task.dependencies.map((id) => {
        const dependency = byId.get(id);
        return { id, status: dependency.status };
      });
      const unfinishedDependencies = dependencies.filter((dependency) => dependency.status !== "completed");
      const retryAt = task.retry_after ? Date.parse(task.retry_after) : null;
      const reasons = [];
      if (unfinishedDependencies.length) {
        reasons.push({
          type: "dependencies",
          tasks: unfinishedDependencies,
        });
      }
      if (retryAt !== null && retryAt > now) {
        reasons.push({
          type: "retry_window",
          retry_after: task.retry_after,
        });
      }
      return {
        id: task.id,
        status: task.status,
        priority: task.priority,
        dependencies,
        reasons,
        ready: reasons.length === 0,
      };
    });
  const readyCount = candidates.filter((candidate) => candidate.ready).length;
  return {
    ready_count: readyCount,
    candidate_count: candidates.length,
    candidates,
    summary: readyCount > 0
      ? readyCount + " task(s) are ready."
      : candidates.length === 0
        ? "No queued or retry-wait tasks exist; inspect the roadmap and owner-approved task source."
        : "No task is ready; inspect the dependency statuses and retry windows listed below.",
  };
}
async function main() {
  const [command, id, ...rest] = process.argv.slice(2);
  const args = Object.fromEntries(rest.map((arg) => { const i = arg.indexOf("="); return [arg.slice(0, i), arg.slice(i + 1)]; }));
  if (command === "claim") return claim();
  if (command === "link-issue") return linkIssue(id, args.url);
  if (command === "release-unstarted") return releaseUnstarted(id, args.run_id, args.reason);
  if (command === "recover-failed-run") return recoverFailedRun(id, args.run_id, args.completed_at, args.reason);
  if (command === "complete") return transition(id, "completed", { evidence: args.evidence, checkpoint: args.checkpoint });
  if (command === "awaiting-validation") return transition(id, "awaiting_validation", { pr_url: args.pr_url, commit_sha: args.commit_sha, checkpoint: args.checkpoint });
  if (command === "retry") return transition(id, "retry_wait", { error: args.error, checkpoint: args.checkpoint });
  if (command === "recover-stale") return recoverStale();
  if (command === "diagnose") { const queue = await load(); console.log(JSON.stringify(buildQueueDiagnostics(queue), null, 2)); return; }
  if (command === "list") { const queue = await load(); console.log(JSON.stringify(queue, null, 2)); return; }
  throw new Error("Usage: node task-queue.mjs <claim|link-issue|release-unstarted|recover-failed-run|complete|awaiting-validation|retry|recover-stale|list> [task-id] [key=value ...]");
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
