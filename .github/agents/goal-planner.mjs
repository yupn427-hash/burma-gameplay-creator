import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { parseGeminiRetryDelay } from "./quota-policy.mjs";
import { fetchGeminiWithRetry } from "./gemini-request.mjs";

/**
 * Ask the planning model for one goal and its dependency-aware task plan.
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
  const systemPrompt = "You are the Goal Planning Agent. Return JSON only with planning_version: 2, one goal (id, title, outcome, acceptance_criteria), and a non-empty tasks array containing at most 25 tasks. Goal and task IDs must be stable lowercase slugs of 3-64 characters matching letters, digits and hyphens. Each task must contain id, title, acceptance_criteria, a finite numeric priority, a non-empty risk string, estimated_files (an integer from 1 to 5), definition_of_done (a non-empty array of explicit verifiable checks), and dependencies (an array of IDs from this same plan). The goal must also include a non-empty definition_of_done array. Estimate the number of files each task will likely change. If any task would require more than five files, split it into smaller independently verifiable tasks, give each subtask its own stable ID and acceptance criteria, and connect them with dependencies in execution order. Never return a task with estimated_files above 5. Do not include status, completed, or completion evidence claims.";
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
        systemInstruction: {
          parts: [{
            text: systemPrompt
          }],
        },
        contents: [{
          role: "user",
          parts: [{ text: inputText }],
        }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 8000,
          responseMimeType: "application/json",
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
  if (!output) throw new Error("Goal planner returned an empty response.");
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
