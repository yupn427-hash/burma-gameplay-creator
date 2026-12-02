import test from "node:test";
import assert from "node:assert/strict";
import { invokeGoalPlanner } from "./goal-planner.mjs";

const validPlan = {
  goal: { id: " goal-1 ", title: " Goal ", outcome: " Outcome ", acceptance_criteria: [" Done "] },
  tasks: [
    { id: "task-b", title: " B ", acceptance_criteria: [" B done "], priority: 1, risk: "low", dependencies: ["task-a"] },
    { id: "task-a", title: " A ", acceptance_criteria: [" A done "], priority: 2, risk: "low", dependencies: [] },
  ],
};

function mockedFetch(text, status = 200) {
  return async (_url, options) => {
    assert.equal(options.method, "POST");
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => status >= 400
        ? { error: { message: "provider unavailable", status: "UNAVAILABLE" } }
        : { candidates: [{ content: { parts: [{ text }] } }] },
    };
  };
}

test("planner returns only normalized validated plan and deterministic execution order", async () => {
  const result = await invokeGoalPlanner({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    fetchImpl: mockedFetch(JSON.stringify(validPlan)),
  });
  assert.equal(result.goal.id, "goal-1");
  assert.equal(result.goal.title, "Goal");
  assert.equal(result.tasks[0].title, "B");
  assert.deepEqual(result.executionOrder, ["task-a", "task-b"]);
  assert.deepEqual(Object.keys(result).sort(), ["executionOrder", "goal", "tasks"]);
});

test("planner rejects malformed JSON", async () => {
  await assert.rejects(
    invokeGoalPlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("{") }),
    /malformed JSON/,
  );
});

test("planner rejects invalid plans without returning an unvalidated fallback", async () => {
  const invalid = { ...validPlan, tasks: [] };
  await assert.rejects(
    invokeGoalPlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(invalid)) }),
    /invalid plan/,
  );
});

test("planner preserves provider status for existing quota classification", async () => {
  await assert.rejects(
    invokeGoalPlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("", 503) }),
    (error) => error.providerStatus === 503 && error.providerCode === "UNAVAILABLE",
  );
});
