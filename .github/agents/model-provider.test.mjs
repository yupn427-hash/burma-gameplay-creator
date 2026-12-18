import test from "node:test";
import assert from "node:assert/strict";
import {
  CLOUDFLARE_FREE_MODEL,
  GROQ_FREE_MODEL,
  fetchAgentModel,
  resolveAgentProvider,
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

test("Groq agent call uses prompt-directed JSON and normalizes response and usage", async () => {
  let request;
  const result = await fetchAgentModel({
    provider: "groq", model: "ignored", apiKey: "test-key", systemPrompt: "Return JSON",
    inputText: "task",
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

test("Groq request uses provider-managed output sizing and low reasoning effort", async () => {
  let requestBody;
  await fetchAgentModel({
    provider: "groq", apiKey: "test-key", systemPrompt: "Return JSON",
    inputText: "task", reasoningEffort: "low",
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 20, completion_tokens: 30, total_tokens: 50 },
      });
    },
  });
  assert.equal(Object.hasOwn(requestBody, "max_completion_tokens"), false);
  assert.equal(requestBody.reasoning_effort, "low");
});

test("Groq retries one HTTP 429 using the bounded retry delay", async () => {
  let calls = 0;
  const sleeps = [];
  const result = await fetchAgentModel({
    provider: "groq", apiKey: "test-key", systemPrompt: "s", inputText: "u",
    sleepImpl: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return mockResponse(429, { error: { message: "rate limited", code: "rate_limit_exceeded" } });
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });
    },
  });
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [5000]);
  assert.equal(result.provider, "groq");
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.candidates[0].content.parts[0].text, JSON.stringify({ ok: true }));
});

test("Groq stops after one retry when the rate limit persists", async () => {
  let calls = 0;
  const sleeps = [];
  const result = await fetchAgentModel({
    provider: "groq", apiKey: "test-key", systemPrompt: "s", inputText: "u",
    sleepImpl: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      calls++;
      return mockResponse(429, { error: { message: "rate limited", code: "rate_limit_exceeded" } });
    },
  });
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [5000]);
  assert.equal(result.response.status, 429);
  assert.equal(result.payload.error.status, "rate_limit_exceeded");
});


test("Cloudflare Workers AI selection requires its token and account ID and pins a Free model", () => {
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "cloudflare" }), /CLOUDFLARE_AI_API_TOKEN/);
  assert.throws(() => resolveAgentProvider({ AGENT_PROVIDER: "cloudflare", CLOUDFLARE_AI_API_TOKEN: "test-token" }), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => resolveAgentProvider({
    AGENT_PROVIDER: "cloudflare", CLOUDFLARE_AI_API_TOKEN: "test-token", CLOUDFLARE_ACCOUNT_ID: "invalid",
  }), /32-character hexadecimal/);
  assert.deepEqual(resolveAgentProvider({
    AGENT_PROVIDER: "cloudflare",
    CLOUDFLARE_AI_API_TOKEN: "test-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_MODEL: "@cf/paid/model",
  }), {
    provider: "cloudflare",
    model: CLOUDFLARE_FREE_MODEL,
    apiKey: "test-token",
    accountId: "a".repeat(32),
  });
});

test("Cloudflare inference never reuses the Worker deployment token", () => {
  assert.throws(() => resolveAgentProvider({
    AGENT_PROVIDER: "cloudflare",
    CLOUDFLARE_API_TOKEN: "deployment-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  }), /CLOUDFLARE_AI_API_TOKEN/);
});

test("Cloudflare Workers AI request uses its account endpoint and normalizes OpenAI-compatible usage", async () => {
  let request;
  const result = await fetchAgentModel({
    provider: "cloudflare", model: "ignored", apiKey: "test-token",
    accountId: "b".repeat(32), systemPrompt: "Return one JSON object",
    inputText: "task",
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
  assert.equal(Object.hasOwn(request.body, "max_tokens"), false);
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
  const result = await fetchAgentModel({
    provider: "cloudflare", apiKey: "test-token", accountId: "e".repeat(32),
    systemPrompt, inputText,
    fetchImpl: async () => mockResponse(200, {
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
    }),
  });
  assert.equal(result.payload.usageMetadata.promptTokenCount, new TextEncoder().encode(systemPrompt + "\n" + inputText).byteLength);
  assert.equal(result.payload.usageMetadata.candidatesTokenCount, 2);
  assert.equal(result.payload.usageMetadata.totalTokenCount,
    result.payload.usageMetadata.promptTokenCount + 2);
});

test("Gemini provider returns the final Retry-After delay for queue-level scheduling", async () => {
  let calls = 0;
  const result = await fetchAgentModel({
    provider: "gemini", model: "test-model", apiKey: "test-key",
    systemPrompt: "Return JSON", inputText: "task",
    sleepImpl: async () => {},
    fetchImpl: async () => {
      calls++;
      return {
        ...mockResponse(503, { error: { message: "high demand" } }),
        headers: { get: (name) => name === "retry-after" ? "120" : null },
      };
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.response.status, 503);
  assert.equal(result.retryDelaySeconds, 120);
});

test("Gemini requests forward strict response schemas to the API", async () => {
  let requestBody;
  const responseSchema = {
    type: "OBJECT",
    required: ["outcome", "files", "notes", "no_change_evidence"],
    properties: {
      outcome: { type: "STRING", enum: ["changes", "no_changes"] },
      files: { type: "ARRAY", items: { type: "OBJECT", properties: { path: { type: "STRING" }, content: { type: "STRING" } } } },
      notes: { type: "ARRAY", items: { type: "STRING" } },
      no_change_evidence: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            criterion: { type: "STRING" },
            rationale: { type: "STRING" },
            files: { type: "ARRAY", items: { type: "STRING" } },
          },
        },
      },
    },
  };
  await fetchAgentModel({
    provider: "gemini", model: "test-model", apiKey: "test-key",
    systemPrompt: "Return the specified JSON", inputText: "task", responseSchema,
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return mockResponse(200, { candidates: [{ content: { parts: [{ text: "{}" }] } }] });
    },
  });
  assert.deepEqual(requestBody.generationConfig.responseSchema, responseSchema);
});

test("Gemini planner requests can enforce an explicit output-token budget", async () => {
  let requestBody;
  await fetchAgentModel({
    provider: "gemini", model: "test-model", apiKey: "test-key",
    systemPrompt: "Return a compact JSON plan", inputText: "task", maxOutputTokens: 4096,
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return mockResponse(200, { candidates: [{ content: { parts: [{ text: "{}" }] } }] });
    },
  });
  assert.equal(requestBody.generationConfig.maxOutputTokens, 4096);
});


test("Gemini 503 falls back to Groq and returns the actual provider", async () => {
  const calls = [];
  const result = await fetchAgentModel({
    provider: "gemini",
    model: "test-model",
    apiKey: "gemini-key",
    fallbackProvider: "groq",
    fallbackApiKey: "groq-key",
    fallbackInputText: "compact task context",
    systemPrompt: "Return JSON",
    inputText: "task",
    sleepImpl: async (ms) => calls.push({ sleep: ms }),
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (url.includes("generativelanguage.googleapis.com")) {
        return mockResponse(503, { error: { message: "temporary high demand" } });
      }
      return mockResponse(200, {
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });
    },
  });
  assert.equal(result.provider, "groq");
  assert.equal(result.fallbackFrom, "gemini");
  assert.equal(result.primaryStatus, 503);
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.candidates[0].content.parts[0].text, JSON.stringify({ ok: true }));
  assert.equal(calls.filter((item) => item.sleep === 5000).length, 1);
  assert.equal(calls.filter((item) => item.url?.includes("generativelanguage.googleapis.com")).length, 2);
  assert.equal(calls.filter((item) => item.url?.includes("api.groq.com")).length, 1);
  assert.equal(calls.find((item) => item.url?.includes("api.groq.com")).body.messages[1].content, "compact task context");
});

test("Groq HTTP failures retain Groq provider identity", async () => {
  const result = await fetchAgentModel({
    provider: "groq", apiKey: "groq-key", systemPrompt: "s", inputText: "u",
    fetchImpl: async () => mockResponse(413, { error: { message: "request too large" } }),
  });
  assert.equal(result.provider, "groq");
  assert.equal(result.response.status, 413);
});

test("Gemini does not use fallback for non-retryable HTTP failures", async () => {
  let calls = 0;
  const result = await fetchAgentModel({
    provider: "gemini", model: "test-model", apiKey: "gemini-key",
    fallbackProvider: "groq", fallbackApiKey: "groq-key",
    systemPrompt: "s", inputText: "u",
    fetchImpl: async () => { calls++; return mockResponse(401, { error: { message: "unauthorized" } }); },
  });
  assert.equal(calls, 1);
  assert.equal(result.provider, "gemini");
  assert.equal(result.response.status, 401);
});
