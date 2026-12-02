import fs from "node:fs/promises";
import { buildDiscoverySnapshot } from "./discovery-snapshot.mjs";
import { validateTaskQueue } from "./task-queue.mjs";
import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";

function safe(value) {
  return String(value ?? "").replace(/[|\r\n]/g, " ").slice(0, 160);
}

export function renderDiscoveryReport(snapshot, roadmap = { total: 0, owner_review_count: 0, items: [], truncated: false }, proposals = { proposed_count: 0, duplicate_count: 0, proposals: [], truncated: false }) {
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
  const proposals = buildRoadmapTaskProposals(roadmap, queue);
  process.stdout.write(renderDiscoveryReport(snapshot, roadmap, proposals));
}

if (import.meta.url === new URL(process.argv[1], "file://").href) {
  main().catch((error) => {
    console.error("Discovery report failed closed: " + String(error?.message || error));
    process.exitCode = 1;
  });
}
