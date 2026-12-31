/**
 * Build a deterministic, read-only snapshot of repository task-queue health.
 * This module emits advisory signals only: it never mutates the queue or creates tasks.
 */
const ACTIVE_QUEUE_STATUSES = new Set(["queued", "retry_wait"]);
const VALID_STATUSES = ["queued", "in_progress", "retry_wait", "awaiting_validation", "blocked", "completed", "cancelled"];

function timestamp(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function byPriorityThenId(a, b) {
  return (Number(b.priority) || 0) - (Number(a.priority) || 0) || String(a.id).localeCompare(String(b.id));
}

export function buildDiscoverySnapshot({ queue, state = {}, now = new Date().toISOString(), staleAfterMinutes = 90 } = {}) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) {
    throw new Error("Discovery requires a version 1 task queue.");
  }
  const nowMs = timestamp(now);
  if (nowMs === null) throw new Error("Discovery now must be a valid timestamp.");
  if (!Number.isFinite(staleAfterMinutes) || staleAfterMinutes < 1) {
    throw new Error("staleAfterMinutes must be a positive finite number.");
  }

  const tasks = queue.tasks;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const counts = Object.fromEntries(VALID_STATUSES.map((status) => [status, 0]));
  for (const task of tasks) {
    if (!task || !VALID_STATUSES.includes(task.status)) throw new Error("Discovery found an invalid task status.");
    counts[task.status]++;
  }

  const ready = [];
  const waitingForDependencies = [];
  const waitingForRetry = [];
  const blocked = [];
  const staleInProgress = [];
  const awaitingValidation = [];

  for (const task of tasks) {
    if (task.status === "blocked") blocked.push(task.id);
    if (task.status === "awaiting_validation") awaitingValidation.push(task.id);
    if (task.status === "in_progress") {
      const activityAt = timestamp(task.updated_at, timestamp(task.started_at));
      if (activityAt !== null && nowMs - activityAt > staleAfterMinutes * 60_000) {
        staleInProgress.push({ task_id: task.id, last_activity_at: new Date(activityAt).toISOString() });
      }
    }
    if (!ACTIVE_QUEUE_STATUSES.has(task.status)) continue;

    const unfinished = (task.dependencies || []).filter((id) => byId.get(id)?.status !== "completed");
    if (unfinished.length) {
      waitingForDependencies.push({ task_id: task.id, dependency_ids: unfinished.slice().sort() });
      continue;
    }
    const retryAt = timestamp(task.retry_after);
    if (retryAt !== null && retryAt > nowMs) {
      waitingForRetry.push({ task_id: task.id, retry_after: new Date(retryAt).toISOString() });
      continue;
    }
    ready.push(task);
  }

  ready.sort(byPriorityThenId);
  blocked.sort();
  staleInProgress.sort((a, b) => a.task_id.localeCompare(b.task_id));
  awaitingValidation.sort();
  waitingForDependencies.sort((a, b) => a.task_id.localeCompare(b.task_id));
  waitingForRetry.sort((a, b) => a.task_id.localeCompare(b.task_id));

  const quotaRetryAt = timestamp(state?.quota?.retry_after);
  const quotaWait = quotaRetryAt !== null && quotaRetryAt > nowMs
    ? { retry_after: new Date(quotaRetryAt).toISOString(), policy: state?.quota?.policy || "unspecified" }
    : null;

  const signals = [];
  if (staleInProgress.length) signals.push({ type: "stale_in_progress", severity: "warning", task_ids: staleInProgress.map((item) => item.task_id) });
  if (blocked.length) signals.push({ type: "blocked_tasks", severity: "warning", task_ids: blocked });
  if (awaitingValidation.length) signals.push({ type: "awaiting_validation", severity: "info", task_ids: awaitingValidation });
  if (waitingForDependencies.length) signals.push({ type: "dependency_wait", severity: "info", task_ids: waitingForDependencies.map((item) => item.task_id) });
  if (waitingForRetry.length) signals.push({ type: "retry_not_due", severity: "info", task_ids: waitingForRetry.map((item) => item.task_id) });
  if (quotaWait) signals.push({ type: "quota_wait", severity: "warning", retry_after: quotaWait.retry_after });

  return {
    generated_at: new Date(nowMs).toISOString(),
    read_only: true,
    task_counts: counts,
    ready_task_ids: ready.map((task) => task.id),
    waiting_for_dependencies: waitingForDependencies,
    waiting_for_retry: waitingForRetry,
    blocked_task_ids: blocked,
    stale_in_progress: staleInProgress,
    awaiting_validation_task_ids: awaitingValidation,
    quota_wait: quotaWait,
    signals,
  };
}
