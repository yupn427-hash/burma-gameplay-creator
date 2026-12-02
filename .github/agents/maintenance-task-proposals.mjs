const TYPES = {
  stale_in_progress: { status: "in_progress", priority: 90, title: "Investigate stale task", criteria: ["Inspect the source task checkpoint and last activity evidence.", "Determine whether the task is active, interrupted or recoverable.", "Record a safe next action without claiming completion or changing protected state."] },
  blocked_task: { status: "blocked", priority: 88, title: "Triage blocked task", criteria: ["Identify the recorded blocker and evidence needed to resolve it.", "Separate owner-review blockers from routine engineering work.", "Record a safe unblock plan without bypassing the blocker or changing permissions."] },
  awaiting_validation: { status: "awaiting_validation", priority: 86, title: "Complete pending validation", criteria: ["Inspect the exact candidate commit and required validation evidence.", "Identify missing allowed checks without changing candidate scope.", "Record pass/fail evidence; do not claim completion without verified evidence."] },
  repeated_failure: { status: "retry_wait", priority: 84, title: "Diagnose repeated task failure", criteria: ["Inspect the structured failure checkpoint and prior attempt evidence.", "Identify a minimal root cause and bounded corrective action.", "Preserve retry limits and do not repeat work without new evidence."] },
};
function hash(value) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) { result ^= value.charCodeAt(index); result = Math.imul(result, 16777619); }
  return (result >>> 0).toString(36);
}
function quotaRelated(task) {
  const evidence = [task.checkpoint, task.last_error_kind, task.last_error, task.error_kind].filter((value) => typeof value === "string").join(" ");
  return /quota|rate.?limit|resource.?exhausted|billing.?limit|monthly.?limit|daily.?limit/i.test(evidence);
}
/** Deterministic, read-only conversion of queue health/failure signals into advisory proposals. */
export function buildMaintenanceTaskProposals({ queue, now = new Date().toISOString(), staleAfterMinutes = 90, limit = 10 } = {}) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Maintenance discovery requires a version 1 task queue.");
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new Error("Maintenance discovery now must be a valid timestamp.");
  if (!Number.isFinite(staleAfterMinutes) || staleAfterMinutes < 1) throw new Error("staleAfterMinutes must be positive.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("Maintenance proposal limit must be 1-50.");
  const existingIds = new Set(queue.tasks.map((task) => task?.id).filter((id) => typeof id === "string"));
  const candidates = [];
  let duplicateCount = 0;
  const signalCounts = { stale_in_progress: 0, blocked_task: 0, awaiting_validation: 0, repeated_failure: 0 };
  for (const task of queue.tasks) {
    if (!task || typeof task.id !== "string" || typeof task.title !== "string") continue;
    let type = null;
    if (task.status === "in_progress") {
      const activity = Date.parse(task.updated_at || task.started_at || "");
      if (Number.isFinite(activity) && nowMs - activity > staleAfterMinutes * 60_000) type = "stale_in_progress";
    } else if (task.status === "blocked") type = "blocked_task";
    else if (task.status === "awaiting_validation") type = "awaiting_validation";
    else if (task.status === "retry_wait" && Number(task.attempt_count) >= 2 && !quotaRelated(task)) type = "repeated_failure";
    if (!type) continue;
    signalCounts[type]++;
    const signal = TYPES[type];
    const signalKey = type + ":" + task.id;
    const id = "maintenance-" + type.replace(/_/g, "-") + "-" + hash(signalKey);
    if (existingIds.has(id)) { duplicateCount++; continue; }
    const ownerReview = task.risk === "owner_review" || task.requires_owner_review === true;
    candidates.push({
      id, title: signal.title + ": " + task.title.slice(0, 120),
      description: "Advisory maintenance proposal generated from " + type + " signal for source task " + task.id + ". Diagnose and recommend a safe next step; do not claim source-task completion.",
      priority: signal.priority, risk: ownerReview ? "owner_review" : "routine",
      requires_owner_review: ownerReview, status: "proposed", acceptance_criteria: signal.criteria,
      dependencies: [], requires_chief_planning: true, auto_queue_eligible: false,
      source_task_id: task.id, maintenance_signal_key: signalKey, signal_type: type,
      blocked_reason: ownerReview ? "Source task requires owner review; this proposal cannot be accepted automatically." : null,
    });
  }
  candidates.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const proposals = candidates.slice(0, limit);
  return { generated_at: new Date(nowMs).toISOString(), read_only: true, signal_counts: signalCounts,
    total_candidates: candidates.length + duplicateCount, proposed_count: proposals.length, duplicate_count: duplicateCount,
    truncated: candidates.length > proposals.length, proposals };
}
