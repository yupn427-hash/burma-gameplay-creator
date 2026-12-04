import test from "node:test";
import assert from "node:assert/strict";
import {
  GROQ_FREE_MODEL,
  assertAgentRequestBudget,
  fetchAgentModel,
  resolveAgentProvider,
  waitForAgentProviderCooldown,
} from "./model-provider.mjs";

function mockResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("provider selection defaults to Gemini and keeps its configured model", () => {
  assert.deepEqual(resolveAgentProvider({ GEMINI_API_KEY: "test-key" }), {
    provider: "gemini", model: "gemini-3.5-flash-lite", apiKey: "test-key",
  });
});

test("Groq selection requires its own key and pins the Free Tier model", () => {
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "groq" }), /GROQ_API_KEY/);
  assert.deepEqual(resolveAgentProvider({ AGENT_PROVIDER: "groq", GROQ_API_KEY: "test-key", GROQ_MODEL: "paid-model" }), {
    provider: "groq", model: GROQ_FREE_MODEL, apiKey: "test-key",
  });
});

test("unknown provider fails closed", () => {
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "other", GEMINI_API_KEY: "key" }), /either gemini or groq/);
});

test("Groq request budget rejects prompts that exceed the documented Free TPM ceiling", () => {
  assert.throws(() => assertAgentRequestBudget({
    provider: "groq", systemPrompt: "x".repeat(7000), inputText: "", maxOutputTokens: 1001,
  }), /no provider request was made/);
});

test("Groq call uses pinned model, JSON mode and normalizes response and usage", async () => {
  let request;
  const result = await fetchAgentModel({
    provider: "groq", model: "ignored", apiKey: "test-key", systemPrompt: "Return JSON",
    inputText: "task", maxOutputTokens: 500,
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
      });
    },
  });
  assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
  assert.equal(request.body.model, GROQ_FREE_MODEL);
  assert.deepEqual(request.body.response_format, { type: "json_object" });
  assert.equal(request.body.reasoning_effort, "medium");
  assert.equal(result.payload.candidates[0].content.parts[0].text, JSON.stringify({ ok: true }));
  assert.deepEqual(result.payload.usageMetadata, { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 });
});

test("Groq request accepts low reasoning effort and forwards its completion cap", async () => {
  let requestBody;
  await fetchAgentModel({
    provider: "groq", apiKey: "test-key", systemPrompt: "Return JSON",
    inputText: "task", maxOutputTokens: 3000, reasoningEffort: "low",
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 },
      });
    },
  });
  assert.equal(requestBody.max_completion_tokens, 3000);
  assert.equal(requestBody.reasoning_effort, "low");
});

test("Groq provider errors are normalized without retries", async () => {
  let calls = 0;
  const result = await fetchAgentModel({
    provider: "groq", apiKey: "test-key", systemPrompt: "s", inputText: "u", maxOutputTokens: 100,
    fetchImpl: async () => { calls++; return mockResponse(429, { error: { message: "rate limited", code: "rate_limit_exceeded" } }); },
  });
  assert.equal(calls, 1);
  assert.equal(result.response.status, 429);
  assert.equal(result.payload.error.status, "rate_limit_exceeded");
});
