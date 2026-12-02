import test from "node:test";
import assert from "node:assert/strict";
import { validateGoalPlan } from "./goal-plan-validator.mjs";

const validPlanFixture = () => ({
  goal: {
    id: "goal-1",
    title: "Test Goal",
    outcome: "Achieve success",
    acceptance_criteria: ["Criterion 1"],
  },
  tasks: [
    {
      id: "task-b",
      title: "Second Task",
      acceptance_criteria: ["Done"],
      priority: 10,
      risk: "low",
      dependencies: ["task-a"],
    },
    {
      id: "task-a",
      title: "First Task",
      acceptance_criteria: ["Done"],
      priority: 20,
      risk: "low",
      dependencies: [],
    },
  ],
});

test("validates a correct plan and returns deterministic topological execution order", () => {
  const input = validPlanFixture();
  const result = validateGoalPlan(input);
  assert.equal(result.valid, true);
  assert.deepEqual(result.executionOrder, ["task-a", "task-b"]);
});

test("rejects missing mandatory goal or task fields", () => {
  const input = {
    goal: { id: "" },
    tasks: [{ id: "t1" }],
  };
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.ok(result.errors.length > 0);
});

test("rejects duplicate task IDs", () => {
  const input = {
    goal: { id: "g1", title: "Goal", outcome: "Outcome", acceptance_criteria: ["ok"] },
    tasks: [
      { id: "dup", title: "Task 1", acceptance_criteria: ["ok"], priority: 1, risk: "low", dependencies: [] },
      { id: "dup", title: "Task 2", acceptance_criteria: ["ok"], priority: 1, risk: "low", dependencies: [] },
    ],
  };
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Duplicate task ID/);
});

test("rejects missing dependency IDs", () => {
  const input = {
    goal: { id: "g1", title: "Goal", outcome: "Outcome", acceptance_criteria: ["ok"] },
    tasks: [
      {
        id: "t1",
        title: "Task 1",
        acceptance_criteria: ["ok"],
        priority: 1,
        risk: "low",
        dependencies: ["non-existent"],
      },
    ],
  };
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /missing dependency ID/);
});

test("rejects self-dependencies", () => {
  const input = {
    goal: { id: "g1", title: "Goal", outcome: "Outcome", acceptance_criteria: ["ok"] },
    tasks: [
      {
        id: "t1",
        title: "Task 1",
        acceptance_criteria: ["ok"],
        priority: 1,
        risk: "low",
        dependencies: ["t1"],
      },
    ],
  };
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /self-dependency/);
});

test("rejects dependency cycles", () => {
  const input = {
    goal: { id: "g1", title: "Goal", outcome: "Outcome", acceptance_criteria: ["ok"] },
    tasks: [
      {
        id: "t1",
        title: "Task 1",
        acceptance_criteria: ["ok"],
        priority: 1,
        risk: "low",
        dependencies: ["t2"],
      },
      {
        id: "t2",
        title: "Task 2",
        acceptance_criteria: ["ok"],
        priority: 1,
        risk: "low",
        dependencies: ["t1"],
      },
    ],
  };
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /cycle detected/);
});

test("rejects planner-supplied completed status or completion claims", () => {
  const input = validPlanFixture();
  input.goal.completed = true;
  const result = validateGoalPlan(input);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /completion status or claims are prohibited/);
});

test("ensures absolute input immutability", () => {
  const input = validPlanFixture();
  const copy = structuredClone(input);
  validateGoalPlan(input);
  assert.deepEqual(input, copy);
});
