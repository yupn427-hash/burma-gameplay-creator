import test from "node:test";
import assert from "node:assert/strict";
import { mergeGoalPlanIntoQueue } from "./goal-plan-queue.mjs";

const baseQueue = () => ({ schema_version: 1, updated_at: "2026-12-01T00:00:00.000Z", tasks: [] });
const plan = () => ({
  goal: { id: "goal-sample", title: "Sample goal", outcome: "Deliver sample", acceptance_criteria: ["works"] },
  tasks: [
    { id: "task-child", title: "Child task", description: "Build child", acceptance_criteria: ["child works"], priority: 20, risk: "low", dependencies: ["task-parent"] },
    { id: "task-parent", title: "Parent task", acceptance_criteria: ["parent works"], priority: 30, risk: "low", dependencies: [] },
  ],
});
test("maps a validated goal plan to complete queued task records", () => {
  const result = mergeGoalPlanIntoQueue(baseQueue(), plan(), { now: Date.parse("2026-12-02T00:00:00.000Z") });
  assert.deepEqual(result.addedTaskIds, ["task-child", "task-parent"]);
  assert.equal(result.duplicate, false);
  const child = result.queue.tasks[0];
  assert.equal(child.status, "queued");
  assert.equal(child.goal_id, "goal-sample");
  assert.deepEqual(child.dependencies, ["task-parent"]);
  assert.equal(child.attempt_count, 0);
  assert.equal(child.description, "Build child");
});
test("is idempotent for the same complete goal plan", () => {
  const first = mergeGoalPlanIntoQueue(baseQueue(), plan());
  const second = mergeGoalPlanIntoQueue(first.queue, plan());
  assert.equal(second.duplicate, true);
  assert.deepEqual(second.addedTaskIds, []);
  assert.equal(second.queue.tasks.length, 2);
});
test("fails closed for partial or conflicting plans under an existing goal ID", () => {
  const first = mergeGoalPlanIntoQueue(baseQueue(), plan());
  const changed = plan();
  changed.tasks = [
    { id: "task-child", title: "Child task", acceptance_criteria: ["child works"], priority: 20, risk: "low", dependencies: ["task-parent-renamed"] },
    { id: "task-parent-renamed", title: "Parent task", acceptance_criteria: ["parent works"], priority: 30, risk: "low", dependencies: [] },
  ];
  assert.throws(() => mergeGoalPlanIntoQueue(first.queue, changed), /different or incomplete task set/);
});
test("rejects task ID collisions with another queued goal", () => {
  const queue = baseQueue();
  queue.tasks.push({
    id:"task-parent",title:"Existing",description:"Existing task",status:"queued",priority:1,dependencies:[],
    attempt_count:0,created_at:"2026-12-01T00:00:00.000Z",retry_after:null,checkpoint:"queued",
    acceptance_criteria:["done"]
  });
  assert.throws(() => mergeGoalPlanIntoQueue(queue, plan()), /already exists in queue/);
});
test("rejects invalid plan priorities and non-queue-safe identifiers", () => {
  const invalid = plan();
  invalid.tasks[0].priority = "high";
  assert.throws(() => mergeGoalPlanIntoQueue(baseQueue(), invalid), /priority must be a finite number/);
  const badId = plan();
  badId.tasks[0].id = "not safe!";
  assert.throws(() => mergeGoalPlanIntoQueue(baseQueue(), badId), /stable lowercase ID/);
});
