import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { parseGeminiRetryDelay } from "./quota-policy.mjs";
import { fetchGeminiWithRetry } from "./gemini-request.mjs";

const stringListSchema = {
  type: "ARRAY",
  minItems: 1,
  maxItems: 8,
  items: { type: "STRING", minLength: 1 },
};
const taskSchema = {
  type: "OBJECT",
  properties: {
    id: { type: "STRING", minLength: 3, maxLength: 64, pattern: "^[a-z0-9][a-z0-9-]{2,63}$" },
    title: { type: "STRING", minLength: 1 },
    acceptance_criteria: stringListSchema,
    priority: { type: "NUMBER" },
    risk: { type: "STRING", minLength: 1 },
    estimated_files: { type: "INTEGER", minimum: 1, maximum: 5 },
    definition_of_done: stringListSchema,
    dependencies: { type: "ARRAY", items: { type: "STRING", minLength: 1 } },
  },
  required: ["id", "title", "acceptance_criteria", "priority", "risk", "estimated_files", "definition_of_done", "dependencies"],
};
const goalPlanResponseSchema = {
  type: "OBJECT",
  properties: {
    planning_version: { type: "INTEGER", enum: [2] },
    goal: {
      type: "OBJECT",
      properties: {
        id: { type: "STRING", minLength: 3, maxLength: 64, pattern: "^[a-z0-9][a-z0-9-]{2,63}$" },
        title: { type: "STRING", minLength: 1 },
        outcome: { type: "STRING", minLength: 1 },
        acceptance_criteria: stringListSchema,
        definition_of_done: stringListSchema,
      },
      required: ["id", "title", "outcome", "acceptance_criteria", "definition_of_done"],
    },
    tasks: { type: "ARRAY", minItems: 1, maxItems: 25, items: taskSchema },
  },
  required: ["planning_version", "goal", "tasks"],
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
  const output = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("");
  if (!output) {
    const finishReason = data?.candidates?.[0]?.finishReason || "unknown";
    throw new Error("Goal planner returned an empty response (finish reason: " + String(finishReason).slice(0, 80) + ").");
  }
  let candidate;
  try {
    candidate = JSON.parse(output);
  } catch {
    throw new Error("Goal planner returned malformed JSON.");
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
