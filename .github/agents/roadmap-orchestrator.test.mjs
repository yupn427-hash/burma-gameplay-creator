import assert from "node:assert/strict";
import test from "node:test";
import { ensureRoadmapGoal, ROADMAP_GOAL_TASK_ID } from "./roadmap-orchestrator.mjs";

const now = "2026-12-09T12:00:00.000Z";
const roadmap = [
  "# Roadmap", "## Stage 4 — Quality and security",
  "- [ ] Add targeted regression coverage.", "- [ ] Add dependency and secret scanning.",
  "## Stage 5 — Autonomous release and maintenance", "- [ ] Verify release health.",
  "## Stage 6 — Outcome-level product delivery", "- [ ] Deliver product outcomes."
].join("\n");

function makeQueue() {
  return { schema_version: 1, updated_at: "2026-12-08T00:00:00.000Z", tasks: [
    { id: "add-task-risk-and-evidence-gates", title: "Risk gates", description: "Done.", status: "completed", priority: 80, dependencies: [], attempt_count: 0, created_at: now, retry_after: null, checkpoint: "Done.", acceptance_criteria: ["Risk gates verified."] },
    { id: "add-goal-planner-and-discovery", title: "Goal planner", description: "Done.", status: "completed", priority: 70, dependencies: [], attempt_count: 0, created_at: now, retry_after: null, checkpoint: "Done.", acceptance_criteria: ["Planner verified."] }
  ] };
}

test("queues one Stage 4–6 goal while Stage 4 has unchecked criteria", () => {
  const value = makeQueue();
  const result = ensureRoadmapGoal({ queue: value, roadmap, now });
  assert.equal(result.changed, true);
  assert.equal(result.task_id, ROADMAP_GOAL_TASK_ID);
  const task = value.tasks.find((item) => item.id === ROADMAP_GOAL_TASK_ID);
  assert.equal(task.status, "queued");
  assert.equal(task.priority, 110);
  assert.equal(task.dependencies.length, 2);
  assert.equal(task.estimated_files, 5);
  assert.ok(task.definition_of_done.length >= 1 && task.definition_of_done.length <= 8);
  assert.match(task.description, /Do not modify database schemas/);
  assert.match(task.description, /gemini-broker-runtime\.mjs/);
});

test("is idempotent and preserves existing task state", () => {
  const value = makeQueue();
  ensureRoadmapGoal({ queue: value, roadmap, now });
  const task = value.tasks.find((item) => item.id === ROADMAP_GOAL_TASK_ID);
  task.status = "awaiting_validation";
  task.attempt_count = 1;
  const result = ensureRoadmapGoal({ queue: value, roadmap, now });
  assert.equal(result.changed, false);
  assert.equal(result.status, "awaiting_validation");
  assert.equal(value.tasks.filter((item) => item.id === ROADMAP_GOAL_TASK_ID).length, 1);
  assert.equal(task.attempt_count, 1);
});

test("normalizes missing retry_after fields in restored queue snapshots", () => {
  const value = makeQueue();
  ensureRoadmapGoal({ queue: value, roadmap, now });
  const task = value.tasks.find((item) => item.id === ROADMAP_GOAL_TASK_ID);
  delete task.retry_after;
  const result = ensureRoadmapGoal({ queue: value, roadmap, now });
  assert.equal(result.changed, true);
  assert.equal(task.retry_after, null);
  assert.equal(task.status, "queued");
});

test("does not enqueue when Stage 4 is complete", () => {
  const value = makeQueue();
  const result = ensureRoadmapGoal({ queue: value, roadmap: roadmap.replaceAll("- [ ]", "- [x]"), now });
  assert.equal(result.changed, false);
  assert.equal(result.reason, "stage-4-complete");
  assert.equal(value.tasks.length, 2);
});

test("fails closed when a prerequisite is not completed", () => {
  const value = makeQueue();
  value.tasks[0].status = "queued";
  assert.throws(() => ensureRoadmapGoal({ queue: value, roadmap, now }), /not completed/);
});

test("rejects duplicate task identities", () => {
  const value = makeQueue();
  value.tasks.push({ ...value.tasks[0] });
  assert.throws(() => ensureRoadmapGoal({ queue: value, roadmap, now }), /duplicate task ID/);
});

test("rejects a roadmap without Stage 4", () => {
  assert.throws(() => ensureRoadmapGoal({ queue: makeQueue(), roadmap: "# No stages", now }), /missing Stage 4/);
});

test("rejects invalid timestamps", () => {
  assert.throws(() => ensureRoadmapGoal({ queue: makeQueue(), roadmap, now: "not-a-date" }), /ISO 8601/);
});
