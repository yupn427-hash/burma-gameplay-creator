import test from "node:test";
import assert from "node:assert/strict";
import {
  CLOUDFLARE_FREE_MODEL,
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
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "other", GEMINI_API_KEY: "key" }), /gemini, groq, or cloudflare/);
});

test("Groq request budget rejects prompts that exceed the documented Free TPM ceiling", () => {
  assert.throws(() => assertAgentRequestBudget({
    provider: "groq", systemPrompt: "x".repeat(7000), inputText: "", maxOutputTokens: 1001,
  }), /no provider request was made/);
});

test("Groq agent call uses prompt-directed JSON and normalizes response and usage", async () => {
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
  assert.equal(Object.hasOwn(request.body, "response_format"), false);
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


test("Cloudflare Workers AI selection requires its token and account ID and pins a Free model", () => {
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "cloudflare" }), /CLOUDFLARE_API_TOKEN/);
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "test-token" }), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => resolveAgentProvider({
    AGENT_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "test-token", CLOUDFLARE_ACCOUNT_ID: "invalid",
  }), /32-character hexadecimal/);
  assert.deepEqual(resolveAgentProvider({
    AGENT_PROVIDER: "cloudflare",
    CLOUDFLARE_API_TOKEN: "test-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_MODEL: "@cf/paid/model",
  }), {
    provider: "cloudflare",
    model: CLOUDFLARE_FREE_MODEL,
    apiKey: "test-token",
    accountId: "a".repeat(32),
  });
});

test("Cloudflare Workers AI request uses its account endpoint and normalizes OpenAI-compatible usage", async () => {
  let request;
  const result = await fetchAgentModel({
    provider: "cloudflare", model: "ignored", apiKey: "test-token",
    accountId: "b".repeat(32), systemPrompt: "Return one JSON object",
    inputText: "task", maxOutputTokens: 900,
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 25, completion_tokens: 15, total_tokens: 40 },
      });
    },
  });
  assert.equal(request.url, "https://api.cloudflare.com/client/v4/accounts/" + "b".repeat(32) + "/ai/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer test-token");
  assert.equal(request.body.model, CLOUDFLARE_FREE_MODEL);
  assert.equal(request.body.max_tokens, 900);
  assert.equal(Object.hasOwn(request.body, "response_format"), false);
  assert.equal(result.payload.candidates[0].content.parts[0].text, JSON.stringify({ ok: true }));
  assert.deepEqual(result.payload.usageMetadata, { promptTokenCount: 25, candidatesTokenCount: 15, totalTokenCount: 40 });
});

test("Cloudflare Workers AI provider errors are normalized without retrying", async () => {
  let calls = 0;
  const result = await fetchAgentModel({
    provider: "cloudflare", apiKey: "test-token", accountId: "c".repeat(32),
    systemPrompt: "s", inputText: "u", maxOutputTokens: 100,
    fetchImpl: async () => {
      calls++;
      return mockResponse(429, { errors: [{ code: 4290, message: "daily neuron limit reached" }] });
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.response.status, 429);
  assert.equal(result.payload.error.message, "daily neuron limit reached");
  assert.equal(result.payload.error.code, 4290);
});


test("Cloudflare Workers AI estimates usage conservatively when the compatible endpoint omits it", async () => {
  const systemPrompt = "Return JSON";
  const inputText = "small task";
  const maxOutputTokens = 123;
  const result = await fetchAgentModel({
    provider: "cloudflare", apiKey: "test-token", accountId: "e".repeat(32),
    systemPrompt, inputText, maxOutputTokens,
    fetchImpl: async () => mockResponse(200, {
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
    }),
  });
  assert.equal(result.payload.usageMetadata.promptTokenCount, new TextEncoder().encode(systemPrompt + "\n" + inputText).byteLength);
  assert.equal(result.payload.usageMetadata.candidatesTokenCount, maxOutputTokens);
  assert.equal(result.payload.usageMetadata.totalTokenCount,
    result.payload.usageMetadata.promptTokenCount + maxOutputTokens);
});
