import test from "node:test";
import assert from "node:assert/strict";
import { buildDiscoverySnapshot } from "./discovery-snapshot.mjs";

const now = "2026-12-02T12:00:00.000Z";
const task = (id, status = "queued", extra = {}) => ({
  id, status, priority: 10, dependencies: [], retry_after: null, ...extra,
});
const queue = (tasks) => ({ schema_version: 1, tasks });

test("classifies ready, dependency-waiting, retry-waiting and completed tasks deterministically", () => {
  const snapshot = buildDiscoverySnapshot({
    queue: queue([
      task("done-task", "completed"),
      task("wait-parent", "queued"),
      task("child-task", "queued", { dependencies: ["wait-parent"], priority: 90 }),
      task("future-task", "retry_wait", { retry_after: "2026-12-02T13:00:00.000Z" }),
      task("ready-low", "queued", { priority: 2 }),
      task("ready-high", "queued", { priority: 20 }),
    ]),
    now,
  });
  assert.deepEqual(snapshot.ready_task_ids, ["ready-high", "wait-parent", "ready-low"]);
  assert.deepEqual(snapshot.waiting_for_dependencies, [{ task_id: "child-task", dependency_ids: ["wait-parent"] }]);
  assert.deepEqual(snapshot.waiting_for_retry, [{ task_id: "future-task", retry_after: "2026-12-02T13:00:00.000Z" }]);
  assert.equal(snapshot.task_counts.completed, 1);
  assert.equal(snapshot.read_only, true);
});

test("surfaces stale work, blocked tasks, validation waits and quota waits", () => {
  const snapshot = buildDiscoverySnapshot({
    queue: queue([
      task("stale-task", "in_progress", { started_at: "2026-12-02T09:00:00.000Z" }),
      task("blocked-task", "blocked"),
      task("pr-task", "awaiting_validation"),
    ]),
    state: { quota: { policy: "free-tier-only", retry_after: "2026-12-03T00:00:00.000Z" } },
    now,
  });
  assert.deepEqual(snapshot.stale_in_progress, [{ task_id: "stale-task", last_activity_at: "2026-12-02T09:00:00.000Z" }]);
  assert.deepEqual(snapshot.blocked_task_ids, ["blocked-task"]);
  assert.deepEqual(snapshot.awaiting_validation_task_ids, ["pr-task"]);
  assert.equal(snapshot.quota_wait.policy, "free-tier-only");
  assert.deepEqual(snapshot.signals.map((signal) => signal.type), [
    "stale_in_progress", "blocked_tasks", "awaiting_validation", "quota_wait",
  ]);
});

test("counts cancelled tasks without treating them as ready", () => {\n  const snapshot = buildDiscoverySnapshot({\n    queue: queue([task("cancelled-task", "cancelled"), task("ready-task", "queued")]),\n    now,\n  });\n  assert.equal(snapshot.task_counts.cancelled, 1);\n  assert.deepEqual(snapshot.ready_task_ids, ["ready-task"]);\n});\n\ntest("does not mutate the supplied queue or state", () => {
  const input = {
    queue: queue([task("immutable-task")]),
    state: { quota: { retry_after: null } },
    now,
  };
  const before = structuredClone(input);
  buildDiscoverySnapshot(input);
  assert.deepEqual(input, before);
});

test("rejects invalid input and timestamps", () => {
  assert.throws(() => buildDiscoverySnapshot({ queue: { schema_version: 2, tasks: [] }, now }), /version 1/);
  assert.throws(() => buildDiscoverySnapshot({ queue: queue([]), now: "not-a-date" }), /valid timestamp/);
  assert.throws(() => buildDiscoverySnapshot({ queue: queue([task("bad-task", "unknown")]), now }), /invalid task status/);
});

test("uses the injected clock for retry and stale boundaries", () => {
  const snapshot = buildDiscoverySnapshot({
    queue: queue([
      task("retry-due", "retry_wait", { retry_after: now }),
      task("just-stale", "in_progress", { updated_at: "2026-12-02T10:29:59.999Z" }),
    ]),
    now,
    staleAfterMinutes: 90,
  });
  assert.deepEqual(snapshot.ready_task_ids, ["retry-due"]);
  assert.deepEqual(snapshot.stale_in_progress.map((item) => item.task_id), ["just-stale"]);
});
