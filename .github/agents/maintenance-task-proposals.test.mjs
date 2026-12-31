import test from "node:test";
import assert from "node:assert/strict";
import { buildMaintenanceTaskProposals } from "./maintenance-task-proposals.mjs";
const now = "2026-12-02T12:00:00.000Z";
const queue = { schema_version: 1, tasks: [
  { id: "stale-task", title: "Stale task", status: "in_progress", updated_at: "2026-12-02T09:00:00.000Z" },
  { id: "blocked-task", title: "Blocked task", status: "blocked" },
  { id: "validation-task", title: "Validation task", status: "awaiting_validation" },
  { id: "retry-task", title: "Repeated failure", status: "retry_wait", attempt_count: 3, checkpoint: "Transient build failure" },
  { id: "quota-task", title: "Quota deferred", status: "retry_wait", attempt_count: 4, checkpoint: "Daily quota exhausted; resume tomorrow" },
  { id: "fresh-task", title: "Fresh task", status: "in_progress", updated_at: "2026-12-02T11:45:00.000Z" },
] };
test("creates bounded read-only proposals from actionable maintenance and failure signals", () => {
  const before = JSON.stringify(queue);
  const result = buildMaintenanceTaskProposals({ queue, now });
  assert.equal(JSON.stringify(queue), before);
  assert.deepEqual(result.signal_counts, { stale_in_progress: 1, blocked_task: 1, awaiting_validation: 1, repeated_failure: 1, failed_deployment: 0, flaky_test: 0, dependency_risk: 0 });
  assert.equal(result.proposed_count, 4);
  assert.ok(result.proposals.every((item) => item.status === "proposed" && item.auto_queue_eligible === false));
  assert.ok(!result.proposals.some((item) => item.source_task_id === "quota-task" || item.source_task_id === "fresh-task"));
});
test("is deterministic and deduplicates proposals already in the queue", () => {
  const first = buildMaintenanceTaskProposals({ queue, now });
  assert.deepEqual(first.proposals, buildMaintenanceTaskProposals({ queue, now }).proposals);
  const extended = { ...queue, tasks: [...queue.tasks, { id: first.proposals[0].id, title: "Existing proposal", status: "queued" }] };
  const next = buildMaintenanceTaskProposals({ queue: extended, now });
  assert.equal(next.proposed_count, 3);
  assert.equal(next.duplicate_count, 1);
  assert.ok(!next.proposals.some((item) => item.id === first.proposals[0].id));
});
test("preserves owner-review requirements from the source task", () => {
  const result = buildMaintenanceTaskProposals({ queue: { schema_version: 1, tasks: [{ id: "protected", title: "Protected", status: "blocked", risk: "owner_review" }] }, now });
  assert.equal(result.proposals[0].risk, "owner_review");
  assert.equal(result.proposals[0].requires_owner_review, true);
});
test("enforces bounds and rejects malformed input", () => {
  const many = { schema_version: 1, tasks: Array.from({ length: 3 }, (_, i) => ({ id: "b-" + i, title: "Blocked " + i, status: "blocked" })) };
  assert.equal(buildMaintenanceTaskProposals({ queue: many, now, limit: 2 }).truncated, true);
  assert.throws(() => buildMaintenanceTaskProposals({ queue: {}, now }), /version 1/);
  assert.throws(() => buildMaintenanceTaskProposals({ queue, now: "bad" }), /timestamp/);
  assert.throws(() => buildMaintenanceTaskProposals({ queue, now, limit: 0 }), /limit/);
});

test("creates read-only proposals from verified workflow and OSV evidence", () => {
  const evidence = {
    schema_version: 1,
    workflow_history: {
      available: true,
      attempt_history_available: true,
      flaky_tests: [{
        run_id: 902,
        run_number: 902,
        workflow: "Browser E2E",
        head_sha: "test-sha",
        attempts: [
          { run_attempt: 1, conclusion: "failure" },
          { run_attempt: 2, conclusion: "success" },
        ],
        url: "https://github.com/acme/repo/actions/runs/902",
      }],
      failed_deployment: {
        run_id: 901,
        run_number: 901,
        head_sha: "deploy-sha",
        conclusion: "failure",
        url: "https://github.com/acme/repo/actions/runs/901",
      },
    },
    dependency_scan: {
      status: "ok",
      advisories: [{
        id: "GHSA-example-1234-5678",
        severity: "high",
        summary: "A high severity test advisory.",
        url: "https://osv.dev/vulnerability/GHSA-example-1234-5678",
        packages: [{ name: "example-package", version: "1.2.3" }],
      }],
    },
  };
  const result = buildMaintenanceTaskProposals({ queue, evidence, now });
  assert.equal(result.signal_counts.failed_deployment, 1);
  assert.equal(result.signal_counts.flaky_test, 1);
  assert.equal(result.signal_counts.dependency_risk, 1);
  const deployment = result.proposals.find((item) => item.signal_type === "failed_deployment");
  const flaky = result.proposals.find((item) => item.signal_type === "flaky_test");
  const dependency = result.proposals.find((item) => item.signal_type === "dependency_risk");
  assert.equal(deployment.source_evidence_id, "workflow-run:901");
  assert.equal(flaky.source_evidence_id, "workflow-run:902");
  assert.equal(dependency.source_evidence_id, "osv:GHSA-example-1234-5678");
  assert.equal(dependency.risk, "owner_review");
  assert.equal(dependency.requires_owner_review, true);
  assert.ok(result.proposals.every((item) => item.auto_queue_eligible === false));
});

test("deduplicates evidence-backed proposals by their stable signal key", () => {
  const evidence = {
    schema_version: 1,
    workflow_history: {
      available: true,
      attempt_history_available: true,
      failed_deployment: { run_id: 777, run_number: 777, head_sha: "sha", conclusion: "failure" },
      flaky_tests: [],
    },
    dependency_scan: { status: "ok", advisories: [] },
  };
  const first = buildMaintenanceTaskProposals({ queue: { schema_version: 1, tasks: [] }, evidence, now });
  const existing = first.proposals[0];
  const second = buildMaintenanceTaskProposals({
    queue: { schema_version: 1, tasks: [{
      id: existing.id,
      title: existing.title,
      status: "queued",
      maintenance_signal_key: existing.maintenance_signal_key,
    }] },
    evidence,
    now,
  });
  assert.equal(second.proposed_count, 0);
  assert.equal(second.duplicate_count, 1);
});

test("rejects unsupported external evidence schema", () => {
  assert.throws(
    () => buildMaintenanceTaskProposals({ queue, evidence: { schema_version: 2 }, now }),
    /schema version 1/,
  );
});
