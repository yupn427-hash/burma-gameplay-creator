import test from "node:test";
import assert from "node:assert/strict";
import {
  GROQ_AGENT_OUTPUT_LIMITS,
  GROQ_AGENT_RUN_OUTPUT_LIMIT,
  GROQ_REQUEST_SAFETY_MARGIN_BYTES,
  GROQ_FREE_TIER_TOKENS_PER_MINUTE,
  fitGroqRequestContext,
  resolveAgentOutputLimit,
} from "./agent-runtime-policy.mjs";

test("Groq output caps give every pipeline agent more room and fit the run reservation", () => {
  const total = Object.values(GROQ_AGENT_OUTPUT_LIMITS).reduce((sum, value) => sum + value, 0);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Research Agent"], 1800);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Goal Planner"], 3500);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Chief Agent"], 1800);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Product and UX Agent"], 1000);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["QA Agent"], 1000);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Developer Agent"], 3000);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Debugger Agent"], 2200);
  assert.equal(GROQ_AGENT_OUTPUT_LIMITS["Security Review Agent"], 700);
  assert.ok(total <= GROQ_AGENT_RUN_OUTPUT_LIMIT, "role caps must fit the run-level reservation");
  assert.equal(resolveAgentOutputLimit("You are Research Agent.", 12000, "groq"), 1800);
  assert.equal(resolveAgentOutputLimit("You are Security Review Agent.", 2500, "groq"), 700);
  assert.equal(resolveAgentOutputLimit("You are Research Agent.", 12000, "gemini"), 12000);
});

test("Groq prompt fitting trims optional context but preserves task and system instructions", () => {
  const systemPrompt = "system";
  const task = "Task: မြန်မာ့ဂိမ်း";
  const inputText = task + "\n\nPROJECT CONTEXT:\n" + "context ".repeat(3000);
  const result = fitGroqRequestContext({ systemPrompt, inputText, maxOutputTokens: 1800 });
  assert.equal(result.contextTrimmed, true);
  assert.ok(result.inputText.startsWith(task + "\n\nPROJECT CONTEXT:\n"));
  assert.ok(result.finalInputBytes <= GROQ_FREE_TIER_TOKENS_PER_MINUTE - 1800 - GROQ_REQUEST_SAFETY_MARGIN_BYTES);
  assert.ok(result.finalInputBytes < result.originalInputBytes);
  assert.ok(result.inputText.endsWith("[context partial]"));
});

test("Groq prompt fitting supports the Goal Planner repository-context marker", () => {
  const task = "Task:\nBuild a Burmese game prototype";
  const inputText = task + "\n\nRepository context:\n" + "မြန်မာ project context ".repeat(500);
  const result = fitGroqRequestContext({
    systemPrompt: "planner system",
    inputText,
    maxOutputTokens: 3500,
    contextMarker: "\n\nRepository context:\n",
  });
  assert.equal(result.contextTrimmed, true);
  assert.ok(result.inputText.startsWith(task + "\n\nRepository context:\n"));
  assert.ok(result.finalInputBytes <= GROQ_FREE_TIER_TOKENS_PER_MINUTE - 3500 - GROQ_REQUEST_SAFETY_MARGIN_BYTES);
  assert.equal(result.inputText.includes("\uFFFD"), false);
});

test("unknown Groq roles receive the conservative default completion cap", () => {
  assert.equal(resolveAgentOutputLimit("Unlisted Agent", 9000, "groq"), 1000);
});

test("Groq prompt fitting leaves short requests unchanged", () => {
  const inputText = "Task: small\n\nPROJECT CONTEXT:\nshort";
  const result = fitGroqRequestContext({ systemPrompt: "system", inputText, maxOutputTokens: 1800 });
  assert.equal(result.inputText, inputText);
  assert.equal(result.contextTrimmed, false);
});

test("Groq prompt fitting fails before provider use when task and instructions alone exceed budget", () => {
  assert.throws(() => fitGroqRequestContext({
    systemPrompt: "system",
    inputText: "Task: " + "x".repeat(9000),
    maxOutputTokens: 1800,
  }), /shorten the task/);
});
