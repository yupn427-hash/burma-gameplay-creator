import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createSupabaseQuotaLedger } from "./shared-quota-ledger.mjs";
import { invokeGoalPlanner } from "./goal-planner.mjs";

const jwtSecret = "disposable-test-jwt-secret-at-least-32-bytes-long";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
  role: "service_role",
  iss: "mock-quota-integration",
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 300,
});
const serviceJwt = unsigned + "." + createHmac("sha256", jwtSecret).update(unsigned).digest("base64url");
const runId = process.env.GITHUB_RUN_ID || "mock-local-run";
const runAttempt = process.env.GITHUB_RUN_ATTEMPT || "1";
const ledger = createSupabaseQuotaLedger({
  url: "http://127.0.0.1:3001",
  serviceRoleKey: serviceJwt,
});

const validPlan = {
  planning_version: 2,
  goal: {
    id: "mock-goal",
    title: "Mock integration goal",
    outcome: "Verify Gemini quota accounting without calling Gemini",
    acceptance_criteria: ["Quota is reserved and reconciled"],
    definition_of_done: ["Disposable database records completed usage"],
  },
  tasks: [{
    id: "mock-task",
    title: "Run mock provider call",
    acceptance_criteria: ["One mock response is validated"],
    priority: 1,
    risk: "low",
    estimated_files: 1,
    definition_of_done: ["Mock integration test passes"],
    dependencies: [],
  }],
};

function mockGeminiResponse({ status = 200, usageMetadata } = {}) {
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.match(String(url), /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/mock-model:generateContent$/);
    assert.equal(options.method, "POST");
    assert.equal(options.headers["x-goog-api-key"], "mock-only-not-a-real-key");
    const request = JSON.parse(options.body);
    assert.equal(request.generationConfig.maxOutputTokens, 8000);
    if (status !== 200) {
      return {
        ok: false,
        status,
        json: async () => ({ error: { message: "mock provider unavailable", status: "UNAVAILABLE" } }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify(validPlan) }] } }],
        usageMetadata: usageMetadata || {
          promptTokenCount: 10,
          candidatesTokenCount: 7,
          totalTokenCount: 17,
        },
      }),
    };
  };
  return { fetchImpl, getCalls: () => calls };
}

test("mock Gemini success reserves and reconciles usage in disposable PostgreSQL", async () => {
  const mock = mockGeminiResponse({});
  const result = await invokeGoalPlanner({
    model: "mock-model",
    apiKey: "mock-only-not-a-real-key",
    task: "Verify mocked Gemini quota integration",
    context: "Disposable test context only",
    quotaLedger: ledger,
    runId,
    runAttempt,
    fetchImpl: mock.fetchImpl,
  });
  assert.equal(result.goal.id, "mock-goal");
  assert.deepEqual(result.executionOrder, ["mock-task"]);
  assert.equal(mock.getCalls(), 1);
});

test("mock provider failure is recorded without retry or paid fallback", async () => {
  const mock = mockGeminiResponse({ status: 503 });
  await assert.rejects(invokeGoalPlanner({
    model: "mock-model",
    apiKey: "mock-only-not-a-real-key",
    task: "Verify mocked Gemini failure accounting",
    context: "Disposable test context only",
    quotaLedger: ledger,
    runId,
    runAttempt,
    fetchImpl: mock.fetchImpl,
    budget: { reserve: () => ({ call: 2 }) },
  }), (error) => error.providerStatus === 503 && error.providerCode === "UNAVAILABLE");
  assert.equal(mock.getCalls(), 1);
});
