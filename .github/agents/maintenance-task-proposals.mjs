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
export function buildMaintenanceTaskProposals({ queue, evidence = null, now = new Date().toISOString(), staleAfterMinutes = 90, limit = 10 } = {}) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Maintenance discovery requires a version 1 task queue.");
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new Error("Maintenance discovery now must be a valid timestamp.");
  if (!Number.isFinite(staleAfterMinutes) || staleAfterMinutes < 1) throw new Error("staleAfterMinutes must be positive.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("Maintenance proposal limit must be 1-50.");
  if (evidence !== null && (
    !evidence || evidence.schema_version !== 1 ||
    !evidence.workflow_history || typeof evidence.workflow_history.available !== "boolean" ||
    typeof evidence.workflow_history.attempt_history_available !== "boolean" ||
    !Array.isArray(evidence.workflow_history.flaky_tests) ||
    !evidence.dependency_scan ||
    !["ok", "partial", "unavailable"].includes(evidence.dependency_scan.status) ||
    !Array.isArray(evidence.dependency_scan.advisories)
  )) {
    throw new Error("Maintenance evidence must match schema version 1.");
  }
  const existingIds = new Set(queue.tasks.map((task) => task?.id).filter((id) => typeof id === "string"));
  const existingSignalKeys = new Set(queue.tasks.map((task) => task?.maintenance_signal_key).filter((key) => typeof key === "string"));
  const candidates = [];
  let duplicateCount = 0;
  const signalCounts = {
    stale_in_progress: 0, blocked_task: 0, awaiting_validation: 0, repeated_failure: 0,
    failed_deployment: 0, flaky_test: 0, dependency_risk: 0,
  };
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
  if (evidence?.workflow_history?.available === true && evidence.workflow_history.failed_deployment) {
    const deployment = evidence.workflow_history.failed_deployment;
    if (Number.isSafeInteger(deployment.run_id) && deployment.run_id > 0) {
      const signalKey = "failed_deployment:" + deployment.run_id;
      signalCounts.failed_deployment++;
      const id = "maintenance-failed-deployment-" + hash(signalKey);
      if (existingIds.has(id) || existingSignalKeys.has(signalKey)) {
        duplicateCount++;
      } else {
        candidates.push({
          id,
          title: "Investigate failed production deployment #" + String(deployment.run_number || deployment.run_id),
          description: "Diagnose the latest failed production deployment. Commit: " + String(deployment.head_sha || "unknown") +
            ". Run: " + String(deployment.url || "GitHub Actions run " + deployment.run_id) +
            ". Identify the first failing step and recommend a bounded fix; do not rerun deployment, change deployment permissions, or claim production recovery.",
          priority: 96,
          risk: "routine",
          requires_owner_review: false,
          status: "proposed",
          acceptance_criteria: [
            "Inspect the exact failed production deployment run and identify the first failing job or step.",
            "Classify the failure as build, test, deploy, Worker health, or homepage smoke-test failure.",
            "Document a bounded remediation plan without triggering a deployment or changing production permissions.",
          ],
          dependencies: [],
          requires_chief_planning: true,
          auto_queue_eligible: false,
          source_evidence_id: "workflow-run:" + deployment.run_id,
          maintenance_signal_key: signalKey,
          signal_type: "failed_deployment",
          blocked_reason: null,
        });
      }
    }
  }

  for (const flaky of evidence?.workflow_history?.available === true && evidence.workflow_history.attempt_history_available === true ? evidence.workflow_history.flaky_tests || [] : []) {
    if (!Number.isSafeInteger(flaky?.run_id) || flaky.run_id < 1 ||
        !["CI", "Browser E2E"].includes(flaky.workflow)) continue;
    const signalKey = "flaky_test:" + flaky.run_id;
    signalCounts.flaky_test++;
    const id = "maintenance-flaky-test-" + hash(signalKey);
    if (existingIds.has(id) || existingSignalKeys.has(signalKey)) {
      duplicateCount++;
      continue;
    }
    candidates.push({
      id,
      title: "Investigate flaky " + flaky.workflow + " run #" + String(flaky.run_number || flaky.run_id),
      description: "A workflow attempt failed and a later attempt succeeded for the same commit " +
        String(flaky.head_sha || "unknown") + ". Compare the recorded attempts and identify a reproducible nondeterministic failure. " +
        String(flaky.url || "Workflow run " + flaky.run_id) + ". Do not claim a test is flaky without a reproducible cause.",
      priority: 92,
      risk: "routine",
      requires_owner_review: false,
      status: "proposed",
      acceptance_criteria: [
        "Compare all recorded attempt conclusions for the exact workflow run and commit.",
        "Identify the failing job or test from the workflow evidence and reproduce the instability where possible.",
        "Add a focused regression test or document why no safe deterministic fix is justified.",
      ],
      dependencies: [],
      requires_chief_planning: true,
      auto_queue_eligible: false,
      source_evidence_id: "workflow-run:" + flaky.run_id,
      maintenance_signal_key: signalKey,
      signal_type: "flaky_test",
      blocked_reason: null,
    });
  }

  for (const advisory of evidence?.dependency_scan?.status !== "unavailable" ? evidence?.dependency_scan?.advisories || [] : []) {
    if (typeof advisory?.id !== "string" || !advisory.id.trim() || !Array.isArray(advisory.packages)) continue;
    const affectedPackages = advisory.packages.filter((dependency) =>
      typeof dependency?.name === "string" && typeof dependency?.version === "string"
    );
    if (!affectedPackages.length) continue;
    const signalKey = "dependency_risk:" + advisory.id;
    signalCounts.dependency_risk++;
    const id = "maintenance-dependency-risk-" + hash(signalKey);
    if (existingIds.has(id) || existingSignalKeys.has(signalKey)) {
      duplicateCount++;
      continue;
    }
    const severity = ["critical", "high", "medium", "low"].includes(advisory.severity) ? advisory.severity : "unknown";
    const ownerReview = ["critical", "high", "unknown"].includes(severity);
    const packageSummary = affectedPackages
      .map((dependency) => dependency.name + "@" + dependency.version)
      .join(", ");
    candidates.push({
      id,
      title: "Review " + severity + " dependency advisory " + advisory.id,
      description: "OSV advisory " + advisory.id + " affects these locked dependencies: " + packageSummary +
        (advisory.packages_truncated ? " (the package list was capped; inspect the full lockfile before acting)." : "") +
        ". Severity: " + severity + ". " + String(advisory.summary || "No advisory summary supplied.") +
        " Source: " + String(advisory.url || "https://osv.dev/vulnerability/" + encodeURIComponent(advisory.id)) +
        ". Verify affected ranges and compatible patched versions before proposing dependency changes.",
      priority: severity === "critical" ? 100 : severity === "high" ? 98 : severity === "medium" ? 80 : 65,
      risk: ownerReview ? "owner_review" : "routine",
      requires_owner_review: ownerReview,
      status: "proposed",
      acceptance_criteria: [
        "Verify the advisory ID, severity, affected packages and locked versions against the supplied OSV evidence.",
        "Determine which listed packages are affected and identify compatible patched versions if they exist.",
        "Run the full relevant test suite and preserve the lockfile's reproducible dependency resolution.",
        ...(advisory.packages_truncated ? ["Inspect the complete lockfile because the evidence package list was capped."] : []),
        ...(ownerReview ? ["Obtain explicit owner review before accepting or changing a high-severity dependency."] : []),
      ],
      dependencies: [],
      requires_chief_planning: true,
      auto_queue_eligible: false,
      source_evidence_id: "osv:" + advisory.id,
      maintenance_signal_key: signalKey,
      signal_type: "dependency_risk",
      blocked_reason: ownerReview ? "High, critical, or unclassified dependency security evidence requires owner review." : null,
    });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const proposals = candidates.slice(0, limit);
  return { generated_at: new Date(nowMs).toISOString(), read_only: true, signal_counts: signalCounts,
    total_candidates: candidates.length + duplicateCount, proposed_count: proposals.length, duplicate_count: duplicateCount,
    truncated: candidates.length > proposals.length, proposals };
}
