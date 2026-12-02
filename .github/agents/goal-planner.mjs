import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { parseGeminiRetryDelay } from "./quota-policy.mjs";

function parseRetryDelay(details) {
  if (!Array.isArray(details)) return 0;
  const retry = details.find((item) => String(item?.["@type"] || "").includes("RetryInfo"));
  const match = String(retry?.retryDelay || "").match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Number(match[1]) : 0;
}

/**
 * Ask the planning model for one goal and its dependency-aware task plan.
 * fetchImpl is injectable so tests never require network access.
 */
export async function invokeGoalPlanner({ model, apiKey, task, context, fetchImpl = fetch }) {
  if (typeof apiKey !== "string" || !apiKey) throw new Error("Goal planner API key is missing.");
  if (typeof task !== "string" || !task.trim()) throw new Error("Goal planner task is empty.");
  const response = await fetchImpl(
    "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: "You are the Goal Planning Agent. Return JSON only with one goal (id, title, outcome, acceptance_criteria) and a non-empty tasks array containing at most 25 tasks. Goal and task IDs must be stable lowercase slugs of 3-64 characters matching letters, digits and hyphens. Each task must contain id, title, acceptance_criteria, a finite numeric priority, a non-empty risk string, and dependencies (an array of IDs from this same plan). Do not include status, completed, or completion evidence claims.",
          }],
        },
        contents: [{
          role: "user",
          parts: [{ text: "Task:\n" + task + "\n\nRepository context:\n" + context }],
        }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 8000,
          responseMimeType: "application/json",
        },
      }),
    },
  );
  const data = await response.json();
  if (!response.ok) {
    const providerError = data?.error || {};
    const error = new Error(String(providerError.message || "Goal planner request failed (" + response.status + ")").slice(0, 1000));
    error.providerStatus = response.status;
    error.providerCode = providerError.status || providerError.code || "";
    error.retryDelaySeconds = parseGeminiRetryDelay(providerError.details);
    throw error;
  }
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
