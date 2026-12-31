import test from "node:test";
import assert from "node:assert/strict";
import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { mergeGoalPlanIntoQueue } from "./goal-plan-queue.mjs";

const task = (id, dependencies = []) => ({
  id, title: `Task ${id}`, acceptance_criteria: ["done"], priority: 10,
  risk: "low", dependencies,
});
const validPlan = () => ({
  goal: { id: "goal-1", title: "Goal", outcome: "Outcome", acceptance_criteria: ["ship"] },
  tasks: [task("task-b", ["task-a"]), task("task-a")],
});

test("accepts valid plan and returns stable topological order", () => {
  const result = validateGoalPlan(validPlan());
  assert.equal(result.valid, true);
  assert.deepEqual(result.executionOrder, ["task-a", "task-b"]);
});
test("uses task ID as deterministic tie-break for independent tasks", () => {
  const plan = validPlan();
  plan.tasks = [task("task-z"), task("task-b"), task("task-a")];
  assert.deepEqual(validateGoalPlan(plan).executionOrder, ["task-a", "task-b", "task-z"]);
});
test("rejects non-object or missing goal and task structures", () => {
  for (const value of [null, [], "bad", {}]) assert.equal(validateGoalPlan(value).valid, false);
});
test("rejects missing, blank, and malformed goal fields", () => {
  const plan = validPlan();
  plan.goal = { id: " ", title: 3, outcome: "", acceptance_criteria: [""] };
  const result = validateGoalPlan(plan);
  assert.equal(result.valid, false);
  assert.ok(result.errors.length >= 4);
});
test("rejects malformed task fields including priority, risk and criteria", () => {
  const plan = validPlan();
  plan.tasks[0] = { id: "task-x", title: "", acceptance_criteria: [], priority: Infinity, risk: "", dependencies: [] };
  const result = validateGoalPlan(plan);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /title/);
  assert.match(result.errors.join(" "), /priority/);
  assert.match(result.errors.join(" "), /risk/);
});
test("rejects duplicate task IDs after trimming", () => {
  const plan = validPlan();
  plan.tasks = [task("same"), task(" same ")];
  assert.match(validateGoalPlan(plan).errors.join(" "), /Duplicate task ID/);
});
test("rejects missing dependencies and non-string dependency IDs", () => {
  const plan = validPlan();
  plan.tasks = [task("task-a", ["task-missing", 42])];
  const result = validateGoalPlan(plan);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /dependency IDs must be non-empty strings/);
  assert.match(result.errors.join(" "), /missing dependency ID/);
});
test("rejects self-dependencies and duplicate dependency IDs", () => {
  const plan = validPlan();
  plan.tasks = [task("task-a", ["task-a", "task-a"])];
  const errors = validateGoalPlan(plan).errors.join(" ");
  assert.match(errors, /self-dependency/);
  assert.match(errors, /duplicate dependency IDs/);
});
test("rejects multi-node dependency cycles", () => {
  const plan = validPlan();
  plan.tasks = [task("task-a", ["task-b"]), task("task-b", ["task-a"])];
  assert.match(validateGoalPlan(plan).errors.join(" "), /cycle detected/);
});
test("rejects planner-supplied completion claims on goal or task", () => {
  for (const target of ["goal", "task"]) {
    const plan = validPlan();
    if (target === "goal") plan.goal.status = "completed";
    else plan.tasks[0].completed = true;
    assert.equal(validateGoalPlan(plan).valid, false);
    assert.match(validateGoalPlan(plan).errors.join(" "), /completion/);
  }
});
test("does not mutate input and returns a normalized independent copy", () => {
  const plan = validPlan();
  plan.goal.title = " Goal ";
  plan.tasks[0].id = " task-b ";
  const original = structuredClone(plan);
  const result = validateGoalPlan(plan);
  assert.deepEqual(plan, original);
  assert.equal(result.valid, true);
  assert.equal(result.plan.goal.title, "Goal");
  assert.equal(result.plan.tasks[0].id, "task-b");
  assert.notEqual(result.plan, plan);
});
test("rejects duplicate task IDs even when dependencies are disconnected", () => {
  const plan = validPlan();
  plan.tasks = [task("task-x"), task("task-x")];
  assert.equal(validateGoalPlan(plan).valid, false);
});

test("planning version 2 requires a one-to-five-file estimate for every task", () => {
  const plan = validPlan();
  plan.planning_version = 2;
  plan.goal.definition_of_done = ["Outcome tests pass"];
  plan.tasks = plan.tasks.map((item) => ({ ...item, estimated_files: 3, definition_of_done: ["Focused tests pass"] }));
  assert.equal(validateGoalPlan(plan).valid, true);
  assert.equal(validateGoalPlan(plan).plan.tasks[0].estimated_files, 3);

  const missing = structuredClone(plan);
  delete missing.tasks[0].estimated_files;
  assert.match(validateGoalPlan(missing).errors.join(" "), /estimated_files is required/);

  const missingGoalDod = structuredClone(plan);
  delete missingGoalDod.goal.definition_of_done;
  assert.match(validateGoalPlan(missingGoalDod).errors.join(" "), /Goal definition_of_done/);

  const missingTaskDod = structuredClone(plan);
  delete missingTaskDod.tasks[0].definition_of_done;
  assert.match(validateGoalPlan(missingTaskDod).errors.join(" "), /definition_of_done is required/);

  const oversized = structuredClone(plan);
  oversized.tasks[0].estimated_files = 6;
  assert.match(validateGoalPlan(oversized).errors.join(" "), /estimated_files must be an integer from 1 to 5/);
});

test("planning version 2 limits goal and task acceptance criteria to eight", () => {
  const plan = validPlan();
  plan.planning_version = 2;
  plan.goal.definition_of_done = ["Goal outcome is verified"];
  plan.tasks = plan.tasks.map((item) => ({
    ...item,
    estimated_files: 2,
    definition_of_done: ["Focused tests pass"],
  }));

  const oversizedGoal = structuredClone(plan);
  oversizedGoal.goal.acceptance_criteria = Array.from({ length: 9 }, (_, index) => `Goal check ${index + 1}`);
  assert.match(validateGoalPlan(oversizedGoal).errors.join(" "), /Goal acceptance_criteria cannot contain more than 8 checks/);

  const oversizedTask = structuredClone(plan);
  oversizedTask.tasks[0].acceptance_criteria = Array.from({ length: 9 }, (_, index) => `Task check ${index + 1}`);
  assert.match(validateGoalPlan(oversizedTask).errors.join(" "), /acceptance_criteria cannot contain more than 8 checks/);
});
test("rejects unsupported planning versions", () => {
  const plan = validPlan();
  plan.planning_version = 3;
  assert.match(validateGoalPlan(plan).errors.join(" "), /Planning version must be 1 or 2/);
});

test("maps validated definition-of-done checks into the durable task and issue brief", () => {
  const plan = validPlan();
  plan.planning_version = 2;
  plan.goal.definition_of_done = ["Goal outcome is verified"];
  plan.tasks = plan.tasks.map((item) => ({
    ...item,
    estimated_files: 2,
    definition_of_done: ["Focused tests pass", "No security regression"],
  }));
  const result = mergeGoalPlanIntoQueue({ schema_version: 1, tasks: [] }, plan, {
    now: Date.parse("2026-12-02T06:00:00.000Z"),
  });
  const task = result.queue.tasks[0];
  assert.deepEqual(task.definition_of_done, ["Focused tests pass", "No security regression"]);
  assert.match(task.description, /Acceptance criteria:/);
  assert.match(task.description, /Definition of done:/);
  assert.match(task.description, /No security regression/);
});
