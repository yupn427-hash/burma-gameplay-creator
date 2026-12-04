import test from "node:test";
import assert from "node:assert/strict";
import { invokeGoalPlanner } from "./goal-planner.mjs";
import { CLOUDFLARE_FREE_MODEL, GROQ_FREE_MODEL } from "./model-provider.mjs";

const validPlan = {
  planning_version: 2,
  goal: { id: " goal-1 ", title: " Goal ", outcome: " Outcome ", acceptance_criteria: [" Done "], definition_of_done: ["Tests pass", "No secret exposure"] },
  tasks: [
    { id: "task-b", title: " B ", acceptance_criteria: [" B done "], priority: 1, risk: "low", estimated_files: 3, definition_of_done: ["Focused tests pass"], dependencies: ["task-a"] },
    { id: "task-a", title: " A ", acceptance_criteria: [" A done "], priority: 2, risk: "low", estimated_files: 2, definition_of_done: ["Build passes"], dependencies: [] },
  ],
};


function invokeWithLedger(options) {
  const quotaLedger = {
    reserve: async () => ({ reservationId: "test-reservation", estimatedInputTokens: 1 }),
    complete: async () => {},
    fail: async () => {},
  };
  return invokeGoalPlanner({
    runId: "123456789",
    runAttempt: "1",
    quotaLedger,
    ...options,
  });
}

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
  const result = await invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    fetchImpl: mockedFetch(JSON.stringify(validPlan)),
  });
  assert.equal(result.goal.id, "goal-1");
  assert.equal(result.goal.title, "Goal");
  assert.equal(result.tasks[0].title, "B");
  assert.deepEqual(result.executionOrder, ["task-a", "task-b"]);
  assert.deepEqual(Object.keys(result).sort(), ["executionOrder", "goal", "tasks"]);
});

test("planner classifies malformed HTTP-success output with safe response diagnostics", async () => {
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("{") }),
    (error) => error.providerStatus === 200
      && error.providerCode === "MALFORMED_RESPONSE"
      && /HTTP 200/.test(error.message)
      && /response chars: 1/.test(error.message),
  );
});

test("planner identifies output-token truncation without retrying or fabricating a plan", async () => {
  const quotaEvents = [];
  const quotaLedger = {
    reserve: async () => ({ reservationId: "truncated-response" }),
    complete: async (_id, usage) => quotaEvents.push({ type: "complete", usage }),
    fail: async (_id, code) => quotaEvents.push({ type: "fail", code }),
  };
  await assert.rejects(invokeWithLedger({
    model: "test", apiKey: "key", task: "task", context: "", quotaLedger,
    fetchImpl: async () => ({
      ok: true, status: 200,
      json: async () => ({
        candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"planning_version":2' }] } }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 8000, totalTokenCount: 8020 },
      }),
    }),
  }), (error) => error.providerStatus === 200
    && error.providerCode === "MALFORMED_RESPONSE"
    && /truncated at the output-token limit/.test(error.message));
  assert.equal(quotaEvents.length, 1);
  assert.equal(quotaEvents[0].type, "complete");
});

test("planner rejects invalid plans without returning an unvalidated fallback", async () => {
  const invalid = { ...validPlan, tasks: [] };
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(invalid)) }),
    /invalid plan/,
  );
});

test("planner preserves provider status for existing quota classification", async () => {
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("", 503) }),
    (error) => error.providerStatus === 503 && error.providerCode === "UNAVAILABLE",
  );
});

test("planner keeps the Gemini response schema structural and validates bounds locally", async () => {
  let requestBody;
  await invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a large feature", context: "context",
    fetchImpl: async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(validPlan) }] } }] }) };
    },
  });
  const instruction = requestBody.systemInstruction.parts[0].text;
  const schema = requestBody.generationConfig.responseSchema;
  const task = schema.properties.tasks.items;
  assert.match(instruction, /planning_version must be 2/);
  assert.match(instruction, /never omit acceptance_criteria or definition_of_done/);
  assert.match(instruction, /split it into smaller independently verifiable tasks/);
  assert.equal(requestBody.generationConfig.responseMimeType, "application/json");
  assert.equal(schema.type, "OBJECT");
  assert.equal(schema.properties.planning_version.type, "INTEGER");
  assert.equal(schema.properties.goal.properties.acceptance_criteria.type, "ARRAY");
  assert.equal(schema.properties.tasks.type, "ARRAY");
  assert.equal(task.properties.acceptance_criteria.type, "ARRAY");
  assert.equal(task.properties.definition_of_done.type, "ARRAY");
  assert.equal(task.properties.estimated_files.type, "INTEGER");
  assert.equal(task.properties.dependencies.items.type, "STRING");

  const forbiddenKeys = new Set(["minItems", "maxItems", "minimum", "maximum", "pattern", "format", "enum"]);
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    for (const key of Object.keys(node)) {
      assert.equal(forbiddenKeys.has(key), false, `provider schema must not contain ${key}`);
      visit(node[key]);
    }
  };
  visit(schema);
  assert.deepEqual(schema.required, ["planning_version", "goal", "tasks"]);
  assert.equal(Object.hasOwn(schema.properties.goal, "required"), false);
  assert.equal(Object.hasOwn(task, "required"), false);
});
test("planner rejects a v2 task whose file estimate exceeds the five-file limit", async () => {
  const oversized = structuredClone(validPlan);
  oversized.tasks[0].estimated_files = 6;
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(oversized)) }),
    /estimated_files must be an integer from 1 to 5/,
  );
});

test("goal planner reserves its output-token budget before making a provider request", async () => {
  const reservations = [];
  await invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    budget: { reserve: (entry) => { reservations.push(entry); return { call: 2, remaining_calls: 5 }; } },
    fetchImpl: mockedFetch(JSON.stringify(validPlan)),
  });
  assert.deepEqual(reservations, [{ role: "Goal Planner", maxOutputTokens: 8000 }]);
});

test("goal planner does not call the provider when its budget is exhausted", async () => {
  let called = false;
  await assert.rejects(invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    budget: { reserve: () => { throw new Error("Agent run output-token budget exhausted"); } },
    fetchImpl: async () => { called = true; throw new Error("Provider should not be called."); },
  }), /output-token budget exhausted/);
  assert.equal(called, false);
});


test("goal planner reserves shared quota before the provider and records actual usage", async () => {
  const events = [];
  const quotaLedger = {
    reserve: async (entry) => {
      events.push({ type: "reserve", entry });
      return { reservationId: "reservation-1", estimatedInputTokens: 100 };
    },
    complete: async (id, usage) => {
      events.push({ type: "complete", id, usage });
    },
    fail: async (id, code) => {
      events.push({ type: "fail", id, code });
    },
  };
  const result = await invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    runId: "123456789", runAttempt: "1", quotaLedger,
    budget: { reserve: () => ({ call: 2 }) },
    fetchImpl: async (_url, options) => {
      events.push({ type: "provider", body: JSON.parse(options.body) });
      return {
        ok: true, status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(validPlan) }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, totalTokenCount: 150 },
        }),
      };
    },
  });
  assert.equal(result.goal.id, "goal-1");
  assert.deepEqual(events.map((event) => event.type), ["reserve", "provider", "complete"]);
  assert.equal(events[0].entry.idempotencyKey, "123456789:1:build:2:Goal Planner");
  assert.equal(events[2].id, "reservation-1");
  assert.equal(events[2].usage.totalTokenCount, 150);
});

test("goal planner fails closed without a shared quota reservation", async () => {
  let providerCalled = false;
  await assert.rejects(invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    quotaLedger: {
      reserve: async () => { throw new Error("ledger unavailable"); },
      complete: async () => {},
      fail: async () => {},
    },
    fetchImpl: async () => { providerCalled = true; throw new Error("provider must not run"); },
  }), /ledger unavailable/);
  assert.equal(providerCalled, false);
});

test("goal planner refuses to call Gemini when no shared ledger is supplied", async () => {
  let providerCalled = false;
  await assert.rejects(invokeGoalPlanner({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "context",
    runId: "123456789",
    fetchImpl: async () => { providerCalled = true; throw new Error("provider must not run"); },
  }), /shared quota ledger is required/);
  assert.equal(providerCalled, false);
});


test("planner retries transient 503 with one quota reservation and one reconciliation", async () => {
  const events = [];
  const waits = [];
  let calls = 0;
  const quotaLedger = {
    reserve: async (entry) => { events.push({ type: "reserve", entry }); return { reservationId: "one-reservation" }; },
    complete: async (id, usage) => events.push({ type: "complete", id, usage }),
    fail: async (id, code) => events.push({ type: "fail", id, code }),
  };
  const result = await invokeWithLedger({
    model: "gemini-3.8-flash", apiKey: "test-key", task: "Implement a goal", context: "",
    quotaLedger,
    sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async (_url, options) => {
      calls++;
      const body = JSON.parse(options.body);
      assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, "MEDIUM");
      if (calls === 1) {
        return {
          ok: false, status: 503,
          clone: () => ({ json: async () => ({ error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "1.5s" }] } }) }),
          json: async () => ({ error: { message: "temporarily unavailable", status: "UNAVAILABLE" } }),
        };
      }
      return {
        ok: true, status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(validPlan) }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 },
        }),
      };
    },
  });
  assert.equal(result.goal.id, "goal-1");
  assert.equal(calls, 2);
  assert.deepEqual(waits, [1500]);
  assert.deepEqual(events.map((event) => event.type), ["reserve", "complete"]);
  assert.equal(events[1].id, "one-reservation");
});

test("planner records one quota failure after bounded transient retries are exhausted", async () => {
  const events = [];
  const waits = [];
  let calls = 0;
  const quotaLedger = {
    reserve: async () => { events.push("reserve"); return { reservationId: "one-reservation" }; },
    complete: async () => events.push("complete"),
    fail: async (id, code) => events.push({ type: "fail", id, code }),
  };
  await assert.rejects(invokeWithLedger({
    model: "gemini-3.8-flash", apiKey: "test-key", task: "Implement a goal", context: "",
    quotaLedger,
    sleepImpl: async (ms) => waits.push(ms),
    fetchImpl: async () => {
      calls++;
      return {
        ok: false, status: 503,
        clone: () => ({ json: async () => ({ error: { message: "overloaded" } }) }),
        json: async () => ({ error: { message: "overloaded", status: "UNAVAILABLE" } }),
      };
    },
  }), (error) => error.providerStatus === 503);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(events.filter((event) => event === "reserve").length, 1);
  assert.equal(events.filter((event) => event?.type === "fail").length, 1);
  assert.equal(events.some((event) => event === "complete"), false);
});

test("planner requires only the top-level envelope and validates nested fields locally", async () => {
  let schema;
  await invokeWithLedger({
    model: "test-model", apiKey: "test-key", task: "Implement a goal", context: "",
    fetchImpl: async (_url, options) => {
      schema = JSON.parse(options.body).generationConfig.responseSchema;
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(validPlan) }] } }] }) };
    },
  });
  const task = schema.properties.tasks.items;
  assert.deepEqual(Object.keys(schema.properties).sort(), ["goal", "planning_version", "tasks"]);
  assert.deepEqual(Object.keys(schema.properties.goal.properties).sort(), ["acceptance_criteria", "definition_of_done", "id", "outcome", "title"]);
  assert.deepEqual(Object.keys(task.properties).sort(), ["acceptance_criteria", "definition_of_done", "dependencies", "estimated_files", "id", "priority", "risk", "title"]);
  assert.deepEqual(schema.required, ["planning_version", "goal", "tasks"]);
  assert.equal(Object.hasOwn(schema.properties.goal, "required"), false);
  assert.equal(Object.hasOwn(task, "required"), false);
});
test("planner rejects schema-incomplete model output instead of inventing criteria", async () => {
  const incomplete = structuredClone(validPlan);
  delete incomplete.tasks[0].acceptance_criteria;
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(incomplete)) }),
    /acceptance criteria must be a non-empty array/,
  );
});


test("planner locally requires explicit planning version 2", async () => {
  const legacy = structuredClone(validPlan);
  delete legacy.planning_version;
  await assert.rejects(
    invokeWithLedger({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(legacy)) }),
    /must return planning_version 2/,
  );
});


test("planner uses Groq JSON mode and validates the normalized response locally", async () => {
  let request;
  const result = await invokeWithLedger({
    provider: "groq", model: "ignored-model", apiKey: "test-groq-key",
    task: "Implement a simple counter", context: "",
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true, status: 200,
        json: async () => ({
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify(validPlan) } }],
          usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 },
        }),
      };
    },
  });
  assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(request.body.model, GROQ_FREE_MODEL);
  assert.deepEqual(request.body.response_format, { type: "json_object" });
  assert.equal(request.body.reasoning_effort, "low");
  assert.equal(request.body.max_completion_tokens, 3500);
  assert.match(request.body.messages[0].content, /Return 1-5 tasks/);
  assert.match(request.body.messages[0].content, /1-3 concise checks/);
  assert.equal(Object.hasOwn(request.body, "responseSchema"), false);
  assert.equal(result.goal.id, "goal-1");
});


test("planner routes Cloudflare Workers AI through its account endpoint and validates JSON locally", async () => {
  let request;
  const accountId = "d".repeat(32);
  const result = await invokeWithLedger({
    provider: "cloudflare", model: "ignored-model", apiKey: "test-cloudflare-token", accountId,
    task: "Implement a simple counter", context: "",
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true, status: 200,
        json: async () => ({
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify(validPlan) } }],
          usage: { prompt_tokens: 140, completion_tokens: 90, total_tokens: 230 },
        }),
      };
    },
  });
  assert.equal(request.url, "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer test-cloudflare-token");
  assert.equal(request.body.model, CLOUDFLARE_FREE_MODEL);
  assert.equal(request.body.max_tokens, 8000);
  assert.equal(Object.hasOwn(request.body, "response_format"), false);
  assert.equal(result.goal.id, "goal-1");
});
