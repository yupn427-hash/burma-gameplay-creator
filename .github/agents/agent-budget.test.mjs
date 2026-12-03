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

test("supports the complete nine-call run including both bounded repair attempts and security review", () => {
  const budget = new AgentBudget({ maxCalls: 9, maxOutputTokens: 43500, maxElapsedMs: 18 * 60_000, now: () => 1000 });
  const reservations = [3500, 8000, 3500, 2500, 2500, 12000, 4500, 4500, 2500];
  for (const maxOutputTokens of reservations) {
    budget.reserve({ role: "Agent workflow stage", maxOutputTokens });
  }
  assert.equal(budget.calls, 9);
  assert.equal(budget.reservedOutputTokens, 43500);
  assert.throws(() => budget.reserve({ role: "Unexpected extra call", maxOutputTokens: 1 }), /model-call budget exhausted/);
});
