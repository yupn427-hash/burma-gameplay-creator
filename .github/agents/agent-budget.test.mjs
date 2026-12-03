import test from "node:test";
import assert from "node:assert/strict";
import { AgentBudget } from "./agent-budget.mjs";

test("reserves calls and output tokens within the configured limits", () => {
  let now = 1000;
  const budget = new AgentBudget({ maxCalls: 2, maxOutputTokens: 500, maxElapsedMs: 10000, now: () => now });
  const first = budget.reserve({ role: "Research", maxOutputTokens: 300 });
  now += 500;
  const second = budget.reserve({ role: "Planner", maxOutputTokens: 200 });
  assert.equal(first.call, 1);
  assert.equal(second.call, 2);
  assert.equal(second.remaining_calls, 0);
  assert.equal(second.remaining_output_tokens, 0);
  assert.equal(second.remaining_wall_ms, 9500);
});

test("fails closed before exceeding the model-call cap", () => {
  const budget = new AgentBudget({ maxCalls: 1, maxOutputTokens: 1000, now: () => 1000 });
  budget.reserve({ role: "Research", maxOutputTokens: 100 });
  assert.throws(() => budget.reserve({ role: "Planner", maxOutputTokens: 100 }), /model-call budget exhausted/);
});

test("fails closed before exceeding the reserved output-token cap", () => {
  const budget = new AgentBudget({ maxCalls: 3, maxOutputTokens: 500, now: () => 1000 });
  budget.reserve({ role: "Research", maxOutputTokens: 300 });
  assert.throws(() => budget.reserve({ role: "Planner", maxOutputTokens: 201 }), /output-token budget exhausted/);
});

test("fails closed after the wall-clock budget expires", () => {
  let now = 1000;
  const budget = new AgentBudget({ maxCalls: 3, maxOutputTokens: 1000, maxElapsedMs: 1000, now: () => now });
  budget.reserve({ role: "Research", maxOutputTokens: 100 });
  now = 2000;
  assert.throws(() => budget.reserve({ role: "Planner", maxOutputTokens: 100 }), /wall-clock budget exhausted/);
});

test("rejects malformed budget configuration and reservations", () => {
  assert.throws(() => new AgentBudget({ maxCalls: 0 }), /maxCalls/);
  assert.throws(() => new AgentBudget({ maxOutputTokens: 0 }), /maxOutputTokens/);
  assert.throws(() => new AgentBudget({ maxElapsedMs: 0 }), /maxElapsedMs/);
  const budget = new AgentBudget();
  assert.throws(() => budget.reserve({ role: "Research", maxOutputTokens: 0 }), /reservation/);
});


test("rejects unsafe integer call and token budgets", () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => new AgentBudget({ maxCalls: unsafe }), /maxCalls must be a positive safe integer/);
  assert.throws(() => new AgentBudget({ maxOutputTokens: unsafe }), /maxOutputTokens must be a positive safe integer/);
  const budget = new AgentBudget();
  assert.throws(() => budget.reserve({ role: "Research", maxOutputTokens: unsafe }), /safe-integer reservation/);
});

test("rejects non-finite clock values before provider calls", () => {
  assert.throws(() => new AgentBudget({ now: () => Number.NaN }), /finite timestamp/);
  let calls = 0;
  const budget = new AgentBudget({ now: () => (calls++ === 0 ? 1000 : Number.NaN) });
  assert.throws(() => budget.reserve({ role: "Research", maxOutputTokens: 100 }), /invalid timestamp/);
  assert.equal(budget.calls, 0);
  assert.equal(budget.reservedOutputTokens, 0);
});
