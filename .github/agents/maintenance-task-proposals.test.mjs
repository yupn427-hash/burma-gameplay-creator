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
  assert.deepEqual(result.signal_counts, { stale_in_progress: 1, blocked_task: 1, awaiting_validation: 1, repeated_failure: 1 });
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
