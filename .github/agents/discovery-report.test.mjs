import test from "node:test";
import assert from "node:assert/strict";
import { renderDiscoveryReport } from "./discovery-report.mjs";
import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";

const snapshot = {
  generated_at: "2026-12-02T03:00:00.000Z",
  task_counts: { queued: 2, in_progress: 1, retry_wait: 0, awaiting_validation: 1, blocked: 0, completed: 3 },
  ready_task_ids: ["task-ready"],
  waiting_for_dependencies: [{ task_id: "task-child", dependency_ids: ["task-parent"] }],
  waiting_for_retry: [],
  blocked_task_ids: [],
  stale_in_progress: [{ task_id: "task-stale", last_activity_at: "2026-12-02T00:00:00.000Z" }],
  awaiting_validation_task_ids: ["task-pr"],
  quota_wait: null,
  signals: [
    { type: "stale_in_progress", severity: "warning", task_ids: ["task-stale"] },
    { type: "dependency_wait", severity: "info", task_ids: ["task-child"] }
  ]
};

test("renders a bounded human-readable read-only discovery report", () => {
  const report = renderDiscoveryReport(snapshot);
  assert.match(report, /Autonomous queue discovery/);
  assert.match(report, /task-ready/);
  assert.match(report, /task-child/);
  assert.match(report, /task-stale/);
  assert.match(report, /does not claim tasks, change statuses, or create work/);
});

test("handles empty queue snapshots without inventing work", () => {
  const empty = {
    ...snapshot,
    task_counts: { queued: 0, in_progress: 0, retry_wait: 0, awaiting_validation: 0, blocked: 0, completed: 0 },
    ready_task_ids: [], waiting_for_dependencies: [], waiting_for_retry: [],
    blocked_task_ids: [], stale_in_progress: [], awaiting_validation_task_ids: [],
    quota_wait: null, signals: []
  };
  const report = renderDiscoveryReport(empty);
  assert.match(report, /Ready tasks:\*\* None/);
  assert.match(report, /No queue health signals/);
});

test("sanitizes table delimiters and newlines in identifiers", () => {
  const report = renderDiscoveryReport({ ...snapshot, ready_task_ids: ["bad|id\nsecond"] });
  assert.match(report, /bad id second/);
  assert.doesNotMatch(report, /bad\|id/);
});

test("includes read-only roadmap gaps and owner-review signals", () => {
  const roadmap = discoverUnmetRoadmapItems([
    "## Stage 0 — Foundation",
    "- [ ] Verify branch protection and rulesets.",
    "## Stage 2 — Planning",
    "- [ ] Add planner task splitting.",
  ].join("\n"));
  const report = renderDiscoveryReport(snapshot, roadmap);
  assert.match(report, /Unchecked criteria:\*\* 2/);
  assert.match(report, /owner review required/);
  assert.match(report, /does not claim tasks, change statuses, or create work/);
});

test("renders deduplicated roadmap task proposals without claiming queue work", () => {
  const roadmap = discoverUnmetRoadmapItems([
    "## Stage 0 — Foundation",
    "- [ ] Verify branch protection and rulesets.",
    "## Stage 2 — Planning",
    "- [ ] Add planner task splitting.",
  ].join("\n"));
  const proposals = buildRoadmapTaskProposals(roadmap, { tasks: [] });
  const report = renderDiscoveryReport(snapshot, roadmap, proposals);
  assert.match(report, /Draft task proposals/);
  assert.match(report, /owner review required/);
  assert.match(report, /Chief planning required/);
  assert.match(report, /no queue records were created|does not claim tasks, change statuses, or create work/);
});

test("reports external workflow, flaky-test and dependency evidence without overstating unavailable sources", () => {
  const evidence = {
    schema_version: 1,
    workflow_history: {
      available: true,
      recent_run_count: 12,
      latest_deployment: { run_id: 91, conclusion: "failure" },
      failed_deployment: { run_id: 91, run_number: 91 },
      attempt_history_available: true,
      flaky_tests: [{ run_id: 92, workflow: "CI" }],
    },
    dependency_scan: {
      status: "partial",
      scanned_packages: 240,
      advisory_count: 3,
      advisories: [],
      truncated: true,
    },
  };
  const report = renderDiscoveryReport(snapshot, undefined, undefined, evidence);
  assert.ok(report.includes("GitHub workflow history:** Available (12 recent runs)"));
  assert.ok(report.includes("Latest deployment failure:** Run #91"));
  assert.ok(report.includes("Flaky CI/E2E evidence:** 1 verified rerun"));
  assert.ok(report.includes("OSV dependency scan:** partial · 240 packages · 3 advisories"));
  assert.ok(report.includes("Dependency advisory details were capped"));

  const unavailable = renderDiscoveryReport(snapshot, undefined, undefined, {
    schema_version: 1,
    workflow_history: { available: false, error: "permission denied", flaky_tests: [] },
    dependency_scan: { status: "unavailable", scanned_packages: 0, advisories: [] },
  });
  assert.match(unavailable, /no workflow health conclusion is drawn/);
  assert.match(unavailable, /attempt history was not verified/);
});
