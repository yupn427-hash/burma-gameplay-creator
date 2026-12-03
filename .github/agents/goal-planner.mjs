import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { parseGeminiRetryDelay } from "./quota-policy.mjs";
import { fetchGeminiWithRetry } from "./gemini-request.mjs";
import { parseModelJsonObject } from "./model-json.mjs";

// Keep the provider schema structural only. Gemini's constrained-output
// compiler can reject deeply nested required/bounded schemas with HTTP 400
// ("too many states"). Required fields, list sizes and numeric ranges are
// enforced by validateGoalPlan after JSON decoding instead.
const stringListSchema = {
  type: "ARRAY",
  items: { type: "STRING" },
};
const taskSchema = {
  type: "OBJECT",
  properties: {
    id: { type: "STRING" },
    title: { type: "STRING" },
    acceptance_criteria: stringListSchema,
    priority: { type: "NUMBER" },
    risk: { type: "STRING" },
    estimated_files: { type: "INTEGER" },
    definition_of_done: stringListSchema,
    dependencies: { type: "ARRAY", items: { type: "STRING" } },
  },
};
const goalPlanResponseSchema = {
  type: "OBJECT",
  // Require only the three top-level envelope fields. Deep nested required
  // constraints previously made Gemini's schema compiler reject the request;
  // the local validator remains authoritative for every nested field.
  required: ["planning_version", "goal", "tasks"],
  properties: {
    planning_version: { type: "INTEGER" },
    goal: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING" },
        title: { type: "STRING" },
        outcome: { type: "STRING" },
        acceptance_criteria: stringListSchema,
        definition_of_done: stringListSchema,
      },
    },
    tasks: { type: "ARRAY", items: taskSchema },
  },
};

/**
 * Ask the planning model for one goal and its dependency-aware task plan.
 * The provider response schema makes required fields explicit before the
 * independent local validator checks semantics and dependency integrity.
 * fetchImpl is injectable so tests never require network access.
 */
export async function invokeGoalPlanner({ model, apiKey, task, context, fetchImpl = fetch, sleepImpl, budget, quotaLedger, runId = "", runAttempt = "1" }) {
  if (typeof apiKey !== "string" || !apiKey) throw new Error("Goal planner API key is missing.");
  if (typeof task !== "string" || !task.trim()) throw new Error("Goal planner task is empty.");
  if (!quotaLedger || typeof quotaLedger.reserve !== "function"
      || typeof quotaLedger.complete !== "function" || typeof quotaLedger.fail !== "function") {
    throw new Error("A shared quota ledger is required before the Goal Planner can call Gemini.");
  }
  if (typeof runId !== "string" || !runId.trim() || runId.length > 100
      || typeof runAttempt !== "string" || !/^\d+$/.test(runAttempt)) {
    throw new Error("A valid GitHub run ID and attempt are required for quota accounting.");
  }
  const reservation = budget?.reserve({ role: "Goal Planner", maxOutputTokens: 8000 });
  if (reservation) console.log("AGENT_BUDGET " + JSON.stringify(reservation));
  const systemPrompt = [
    "You are the Goal Planning Agent. Return exactly one JSON object matching the supplied response schema.",
    "planning_version must be 2. Include every required field; never omit acceptance_criteria or definition_of_done.",
    "The goal must have a non-empty acceptance_criteria array and a non-empty definition_of_done array.",
    "Every task must have its own non-empty acceptance_criteria array and definition_of_done array, a finite numeric priority, a non-empty risk string, estimated_files as an integer from 1 to 5, and dependencies as an array (use [] when there are none).",
    "Every acceptance_criteria and definition_of_done item must be a concrete, non-empty, independently verifiable string. Do not use null, empty arrays, empty strings, or placeholder values.",
    "Goal and task IDs must be stable lowercase slugs of 3-64 characters matching letters, digits and hyphens. Dependency IDs must refer to tasks in this same plan; do not create self-dependencies, duplicate dependencies, missing references, or cycles.",
    "Return 1-25 tasks. Estimate the number of files each task will likely change. If any task would require more than five files, split it into smaller independently verifiable tasks, give each subtask its own stable ID, acceptance criteria and definition_of_done, and connect them with dependencies in execution order.",
    "Before returning, self-check that every required field exists and every criteria/check array contains 1-8 non-empty strings.",
    "Do not include status, completed, or completion evidence claims.",
  ].join(" ");
  const inputText = "Task:\n" + task + "\n\nRepository context:\n" + context;
  const sharedReservation = await quotaLedger.reserve({
    idempotencyKey: runId + ":" + runAttempt + ":build:" + (reservation?.call || "goal-planner") + ":Goal Planner",
    runId,
    callId: "build:" + (reservation?.call || "goal-planner") + ":Goal Planner",
    inputText: systemPrompt + "\n" + inputText,
    reservedOutputTokens: 8000,
  });
  const response = await fetchGeminiWithRetry(
    "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: inputText }] }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 8000,
          responseMimeType: "application/json",
          responseSchema: goalPlanResponseSchema,
          thinkingConfig: { thinkingLevel: "MEDIUM" },
        },
      }),
    },
    { fetchImpl, ...(sleepImpl ? { sleepImpl } : {}) },
  );
  const data = await response.json();
  if (!response.ok) {
    const providerError = data?.error || {};
    await quotaLedger.fail(sharedReservation.reservationId, "http_" + response.status + "_" + (providerError.status || providerError.code || "provider_error"));
    const error = new Error(String(providerError.message || "Goal planner request failed (" + response.status + ")").slice(0, 1000));
    error.providerStatus = response.status;
    error.providerCode = providerError.status || providerError.code || "";
    error.retryDelaySeconds = parseGeminiRetryDelay(providerError.details);
    throw error;
  }
  await quotaLedger.complete(sharedReservation.reservationId, data?.usageMetadata);
  const candidateResponse = data?.candidates?.[0];
  const parts = candidateResponse?.content?.parts;
  const output = Array.isArray(parts) ? parts.map((part) => part?.text || "").join("") : "";
  const finishReason = String(candidateResponse?.finishReason || "unknown").slice(0, 80);
  const usage = data?.usageMetadata || {};
  console.log("GOAL_PLANNER_RESPONSE " + JSON.stringify({
    http_status: Number(response.status) || null,
    finish_reason: finishReason,
    candidate_count: Array.isArray(data?.candidates) ? data.candidates.length : 0,
    part_count: Array.isArray(parts) ? parts.length : 0,
    response_chars: output.length,
    usage: {
      prompt_tokens: Number(usage.promptTokenCount) || 0,
      output_tokens: Number(usage.candidatesTokenCount) || 0,
      total_tokens: Number(usage.totalTokenCount) || 0,
    },
  }));
  if (!output.trim()) {
    const error = new Error("Goal planner returned an empty response (HTTP " + response.status + "; finish reason: " + finishReason + ").");
    error.providerStatus = Number(response.status) || 200;
    error.providerCode = "EMPTY_MODEL_RESPONSE";
    throw error;
  }
  let candidate;
  try {
    candidate = parseModelJsonObject(output, "Goal planner");
  } catch (cause) {
    const detail = finishReason === "MAX_TOKENS"
      ? "response may have been truncated at the output-token limit"
      : "response content was not one complete JSON object";
    const error = new Error("Goal planner returned malformed JSON (HTTP " + response.status + "; finish reason: " + finishReason + "; " + detail + "; response chars: " + output.length + ").");
    error.providerStatus = Number(response.status) || 200;
    error.providerCode = "MALFORMED_RESPONSE";
    error.cause = cause;
    throw error;
  }
  // The general validator still accepts legacy v1 plans for persisted
  // queue compatibility. Fresh planner responses must explicitly be v2,
  // because provider-side "required" constraints are intentionally omitted.
  if (candidate?.planning_version !== 2) {
    throw new Error("Goal planner must return planning_version 2.");
  }
  const validated = validateGoalPlan(candidate);
  if (!validated.valid) {
    throw new Error("Goal planner returned an invalid plan: " + validated.errors.join("; "));
  }
  return {
    goal: validated.plan.goal,
    tasks: validated.plan.tasks,
    executionOrder: validated.executionOrder,
  };
}
