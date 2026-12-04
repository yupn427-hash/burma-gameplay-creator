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


function invokePlanner(options) {
  return invokeGoalPlanner(options);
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
  const result = await invokePlanner({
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
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("{") }),
    (error) => error.providerStatus === 200
      && error.providerCode === "MALFORMED_RESPONSE"
      && /HTTP 200/.test(error.message)
      && /response chars: 1/.test(error.message),
  );
});

test("planner identifies output-token truncation without retrying or fabricating a plan", async () => {
  await assert.rejects(invokePlanner({
    model: "test", apiKey: "key", task: "task", context: "",
    fetchImpl: async () => ({
      ok: true, status: 200,
      json: async () => ({
        candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"planning_version":2' }] } }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 8000, totalTokenCount: 8020 },
      }),
    }),
  }), (error) => error.providerStatus === 200
    && error.providerCode === "MALFORMED_RESPONSE"
    && /provider reported output truncation/.test(error.message));
});

test("planner rejects invalid plans without returning an unvalidated fallback", async () => {
  const invalid = { ...validPlan, tasks: [] };
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(invalid)) }),
    /between 1 and 5 tasks after one repair attempt/,
  );
});


test("planner repairs one schema-incomplete plan using validator feedback", async () => {
  const incomplete = structuredClone(validPlan);
  delete incomplete.tasks[0].acceptance_criteria;
  let calls = 0;
  let repairRequest = "";
  const result = await invokePlanner({
    model: "test", apiKey: "key", task: "task", context: "",
    fetchImpl: async (_url, options) => {
      calls += 1;
      if (calls === 2) repairRequest = options.body;
      const plan = calls === 1 ? incomplete : validPlan;
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(plan) }] } }] }) };
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.goal.id, "goal-1");
  assert.match(repairRequest, /bounded schema-repair attempt/);
  assert.match(repairRequest, /acceptance criteria must be a non-empty array/);
  assert.match(repairRequest, /Previous JSON plan/);
});

test("planner stops after one failed repair and never fabricates required fields", async () => {
  const incomplete = structuredClone(validPlan);
  delete incomplete.tasks[0].priority;
  let calls = 0;
  await assert.rejects(invokePlanner({
    model: "test", apiKey: "key", task: "task", context: "",
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(incomplete) }] } }] }) };
    },
  }), /invalid plan after one repair attempt/);
  assert.equal(calls, 2);
});

test("planner preserves provider status for existing quota classification", async () => {
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch("", 503) }),
    (error) => error.providerStatus === 503 && error.providerCode === "UNAVAILABLE",
  );
});

test("planner keeps the Gemini response schema structural and validates bounds locally", async () => {
  let requestBody;
  await invokePlanner({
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
  assert.match(instruction, /no more than five tasks total/);
  assert.match(instruction, /at most four acceptance criteria/);
  assert.equal(requestBody.generationConfig.maxOutputTokens, 4096);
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
  assert.deepEqual(schema.properties.goal.required, ["id", "title", "outcome", "acceptance_criteria", "definition_of_done"]);
  assert.deepEqual(task.required, ["id", "title", "acceptance_criteria", "priority", "risk", "estimated_files", "definition_of_done", "dependencies"]);
});
test("planner rejects a v2 task whose file estimate exceeds the five-file limit", async () => {
  const oversized = structuredClone(validPlan);
  oversized.tasks[0].estimated_files = 6;
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(oversized)) }),
    /invalid plan after one repair attempt/,
  );
});

test("planner provider schema requires all nested goal and task fields", async () => {
  let schema;
  await invokePlanner({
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
  assert.deepEqual(schema.properties.goal.required, ["id", "title", "outcome", "acceptance_criteria", "definition_of_done"]);
  assert.deepEqual(task.required, ["id", "title", "acceptance_criteria", "priority", "risk", "estimated_files", "definition_of_done", "dependencies"]);
});
test("planner retries schema-incomplete model output and fails closed if it remains incomplete", async () => {
  const incomplete = structuredClone(validPlan);
  delete incomplete.tasks[0].acceptance_criteria;
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(incomplete)) }),
    /invalid plan after one repair attempt/,
  );
});


test("planner locally requires explicit planning version 2", async () => {
  const legacy = structuredClone(validPlan);
  delete legacy.planning_version;
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(legacy)) }),
    /must return planning_version 2 after one repair attempt/,
  );
});


test("planner uses Groq JSON mode and validates the normalized response locally", async () => {
  let request;
  const result = await invokePlanner({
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
  assert.equal(Object.hasOwn(request.body, "max_completion_tokens"), false);
  assert.match(request.body.messages[0].content, /no more than five tasks total/);
  assert.match(request.body.messages[0].content, /non-empty strings/);
  assert.equal(Object.hasOwn(request.body, "responseSchema"), false);
  assert.equal(result.goal.id, "goal-1");
});


test("planner routes Cloudflare Workers AI through its account endpoint and validates JSON locally", async () => {
  let request;
  const accountId = "d".repeat(32);
  const result = await invokePlanner({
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
  assert.equal(Object.hasOwn(request.body, "max_tokens"), false);
  assert.equal(Object.hasOwn(request.body, "response_format"), false);
  assert.equal(result.goal.id, "goal-1");
});

test("planner calls the selected provider without a project-specific quota ledger or run budget", async () => {
  const result = await invokeGoalPlanner({
    provider: "gemini", model: "test-model", apiKey: "test-key",
    task: "Implement a goal", context: "",
    fetchImpl: mockedFetch(JSON.stringify(validPlan)),
  });
  assert.equal(result.goal.id, "goal-1");
});

test("planner rejects a response that exceeds the bounded five-task plan", async () => {
  const oversized = structuredClone(validPlan);
  oversized.tasks = Array.from({ length: 6 }, (_, index) => ({
    ...structuredClone(validPlan.tasks[0]),
    id: "task-" + String(index + 1),
    dependencies: [],
  }));
  await assert.rejects(
    invokePlanner({ model: "test", apiKey: "key", task: "task", context: "", fetchImpl: mockedFetch(JSON.stringify(oversized)) }),
    /between 1 and 5 tasks after one repair attempt/,
  );
});
