import fs from "node:fs/promises";
import { buildDiscoverySnapshot } from "./discovery-snapshot.mjs";
import { validateTaskQueue } from "./task-queue.mjs";
import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";
import { buildMaintenanceTaskProposals } from "./maintenance-task-proposals.mjs";

function safe(value) {
  return String(value ?? "").replace(/[|\r\n]/g, " ").slice(0, 160);
}

export function renderDiscoveryReport(snapshot, roadmap = { total: 0, owner_review_count: 0, items: [], truncated: false }, proposals = { proposed_count: 0, duplicate_count: 0, proposals: [], truncated: false }, maintenanceEvidence = null) {
  const lines = [
    "## Autonomous queue discovery",
    "",
    `_Read-only snapshot · ${safe(snapshot.generated_at)}_`,
    "",
    "| Queue status | Count |",
    "| --- | ---: |",
    ...Object.entries(snapshot.task_counts).map(([status, count]) => `| ${safe(status)} | ${count} |`),
    "",
    `**Ready tasks:** ${snapshot.ready_task_ids.length ? snapshot.ready_task_ids.map(safe).join(", ") : "None"}`,
    `**Waiting on dependencies:** ${snapshot.waiting_for_dependencies.length}`,
    `**Waiting for retry:** ${snapshot.waiting_for_retry.length}`,
    `**Stale in progress:** ${snapshot.stale_in_progress.length}`,
    `**Blocked:** ${snapshot.blocked_task_ids.length}`,
    `**Awaiting validation:** ${snapshot.awaiting_validation_task_ids.length}`,
    `**Quota wait:** ${snapshot.quota_wait ? safe(snapshot.quota_wait.retry_after) : "No active quota wait"}`,
    "",
    snapshot.signals.length
      ? "### Signals\n" + snapshot.signals.map((signal) => `- ${safe(signal.severity)}: ${safe(signal.type)} (${(signal.task_ids || []).map(safe).join(", ") || "see snapshot"})`).join("\n")
      : "No queue health signals.",
    "",
    "## Unmet roadmap criteria",
    "",
    `**Unchecked criteria:** ${roadmap.total} · **Owner review:** ${roadmap.owner_review_count}`,
    ...(roadmap.items.length ? roadmap.items.slice(0, 8).map((item) => `- ${safe(item.stage)}: ${safe(item.title)}${item.requires_owner_review ? " _(owner review required)_" : ""}`) : ["No unchecked roadmap criteria."]),
    ...(roadmap.truncated ? ["Additional roadmap criteria omitted from this bounded report."] : []),
    "",
    "## Draft task proposals",
    "",
    `**Proposed:** ${proposals.proposed_count} · **Already represented:** ${proposals.duplicate_count}`,
    ...(proposals.proposals.length ? proposals.proposals.slice(0, 6).map((item) => `- \`${safe(item.id)}\` — ${safe(item.title)} (priority ${item.priority}${item.requires_owner_review ? "; owner review required" : "; Chief planning required"})`) : ["No new roadmap task proposals."]),
    ...(proposals.truncated ? ["Additional proposals omitted; no queue records were created."] : []),
    "",
    "## External maintenance evidence",
    "",
    `**GitHub workflow history:** ${maintenanceEvidence?.workflow_history?.available === true ? "Available (" + Number(maintenanceEvidence.workflow_history.recent_run_count || 0) + " recent runs)" : "Unavailable; no workflow health conclusion is drawn"}`,
    `**Latest production deployment:** ${maintenanceEvidence?.workflow_history?.available === true ? (maintenanceEvidence.workflow_history.latest_deployment?.conclusion || "No recent deployment run found") : "Unknown"}`,
    `**Latest deployment failure:** ${maintenanceEvidence?.workflow_history?.available === true ? (maintenanceEvidence.workflow_history.failed_deployment ? "Run #" + safe(maintenanceEvidence.workflow_history.failed_deployment.run_number || maintenanceEvidence.workflow_history.failed_deployment.run_id) : "No failure in the latest deployment run") : "Unknown"}`,
    `**Flaky CI/E2E evidence:** ${maintenanceEvidence?.workflow_history?.available === true && maintenanceEvidence.workflow_history.attempt_history_available === true ? (maintenanceEvidence.workflow_history.flaky_tests?.length || 0) + " verified rerun(s)" : "Unavailable; attempt history was not verified"}`,
    ...(maintenanceEvidence?.workflow_history?.history_truncated ? ["GitHub workflow history reached the 1,000-run API cap; older records may be absent."] : []),
    ...(maintenanceEvidence?.workflow_history?.attempt_history_truncated ? ["Flaky-test attempt inspection was capped at the 10 most recent rerun workflows."] : []),
    `**OSV dependency scan:** ${safe(maintenanceEvidence?.dependency_scan?.status || "unavailable")} · ${Number(maintenanceEvidence?.dependency_scan?.scanned_packages || 0)} packages · ${Number(maintenanceEvidence?.dependency_scan?.advisory_count || 0)} advisories`,
    ...(maintenanceEvidence?.dependency_scan?.error ? ["Dependency scan detail: " + safe(maintenanceEvidence.dependency_scan.error)] : []),
    ...(maintenanceEvidence?.dependency_scan?.truncated ? ["Dependency advisory details were capped; the scan is incomplete."] : []),
    "",
    "> Advisory only. This report does not claim tasks, change statuses, or create work.",
    ""
  ];
  return lines.join("\n");
}

async function main() {
  const queue = JSON.parse(await fs.readFile(".github/agents/tasks.json", "utf8"));
  const state = JSON.parse(await fs.readFile(".github/agents/state.json", "utf8"));
  const roadmapText = await fs.readFile(".github/agents/ROADMAP.md", "utf8");
  validateTaskQueue(queue);
  const snapshot = buildDiscoverySnapshot({ queue, state });
  const roadmap = discoverUnmetRoadmapItems(roadmapText);
  const roadmapProposals = buildRoadmapTaskProposals(roadmap, queue);
  let maintenanceEvidence = null;
  if (process.env.MAINTENANCE_EVIDENCE_PATH) {
    const raw = await fs.readFile(process.env.MAINTENANCE_EVIDENCE_PATH, "utf8");
    if (Buffer.byteLength(raw, "utf8") > 1024 * 1024) throw new Error("Maintenance evidence snapshot exceeds the 1 MiB artifact limit.");
    maintenanceEvidence = JSON.parse(raw);
    if (!maintenanceEvidence || maintenanceEvidence.schema_version !== 1) throw new Error("Maintenance evidence snapshot schema is invalid.");
  }
  const maintenanceProposals = buildMaintenanceTaskProposals({
    queue,
    evidence: maintenanceEvidence,
    now: snapshot.generated_at,
    limit: 10,
  });
  const combined = [...roadmapProposals.proposals, ...maintenanceProposals.proposals].slice(0, 15);
  const proposals = {
    proposed_count: combined.length,
    duplicate_count: roadmapProposals.duplicate_count + maintenanceProposals.duplicate_count,
    proposals: combined,
    truncated: roadmapProposals.truncated || maintenanceProposals.truncated || roadmapProposals.proposals.length + maintenanceProposals.proposals.length > combined.length,
  };
  process.stdout.write(renderDiscoveryReport(snapshot, roadmap, proposals, maintenanceEvidence));
}

if (import.meta.url === new URL(process.argv[1], "file://").href) {
  main().catch((error) => {
    console.error("Discovery report failed closed: " + String(error?.message || error));
    process.exitCode = 1;
  });
}
