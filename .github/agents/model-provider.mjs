import { fetchGeminiWithRetry } from "./gemini-request.mjs";
import { GROQ_FREE_TIER_TOKENS_PER_MINUTE } from "./agent-runtime-policy.mjs";

export { GROQ_FREE_TIER_TOKENS_PER_MINUTE };
export const GROQ_FREE_MODEL = "openai/gpt-oss-120b";
export const CLOUDFLARE_FREE_MODEL = "@cf/zai-org/glm-4.7-flash";
let lastGroqRequestAt = 0;

export function resolveAgentProvider(env = process.env) {
  const provider = String(env.AGENT_PROVIDER || "gemini").trim().toLowerCase();
  if (provider === "gemini") {
    const apiKey = env.GEMINI_API_KEY;
    if (typeof apiKey !== "string" || !apiKey) throw new Error("Missing GEMINI_API_KEY repository secret.");
    return Object.freeze({ provider, model: env.GEMINI_MODEL || "gemini-3.5-flash-lite", apiKey });
  }
  if (provider === "groq") {
    const apiKey = env.GROQ_API_KEY;
    if (typeof apiKey !== "string" || !apiKey) throw new Error("Missing GROQ_API_KEY repository secret.");
    return Object.freeze({ provider, model: GROQ_FREE_MODEL, apiKey });
  }
  if (provider === "cloudflare") {
    const apiKey = env.CLOUDFLARE_API_TOKEN;
    const accountId = env.CLOUDFLARE_ACCOUNT_ID;
    if (typeof apiKey !== "string" || !apiKey) throw new Error("Missing CLOUDFLARE_API_TOKEN repository secret.");
    if (typeof accountId !== "string" || !/^[a-f0-9]{32}$/i.test(accountId)) {
      throw new Error("CLOUDFLARE_ACCOUNT_ID repository variable must be a 32-character hexadecimal account ID.");
    }
    return Object.freeze({ provider, model: CLOUDFLARE_FREE_MODEL, apiKey, accountId });
  }
  throw new Error("AGENT_PROVIDER must be gemini, groq, or cloudflare.");
}

/**
 * Groq Free currently documents an 8K tokens/minute limit for GPT-OSS 120B.
 * UTF-8 bytes are used as a conservative preflight estimate; no request is
 * sent if the estimated prompt plus reserved completion exceeds that ceiling.
 */
export function assertAgentRequestBudget({ provider, systemPrompt, inputText, maxOutputTokens }) {
  if (provider !== "groq") return { estimatedInputTokens: 0, reservedOutputTokens: maxOutputTokens };
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) {
    throw new Error("Groq output-token reservation must be a positive integer.");
  }
  const estimatedInputTokens = new TextEncoder().encode(systemPrompt + "\n" + inputText).byteLength;
  if (estimatedInputTokens + maxOutputTokens > GROQ_FREE_TIER_TOKENS_PER_MINUTE) {
    throw new Error("Groq Free Tier per-minute token budget would be exceeded; no provider request was made.");
  }
  return { estimatedInputTokens, reservedOutputTokens: maxOutputTokens };
}

export async function waitForAgentProviderCooldown(provider, {
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (provider !== "groq") return;
  const current = now();
  if (lastGroqRequestAt > 0) {
    const remaining = 60_000 - (current - lastGroqRequestAt);
    if (remaining > 0) await sleep(remaining);
  }
  lastGroqRequestAt = now();
}

/** Return a Gemini-shaped response payload so the existing validators stay shared. */
export async function fetchAgentModel({
  provider, model, apiKey, accountId, systemPrompt, inputText, maxOutputTokens,
  responseSchema, reasoningEffort = "medium", jsonMode = provider === "gemini", fetchImpl = fetch, sleepImpl,
}) {
  if (provider === "gemini") {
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
            maxOutputTokens,
            responseMimeType: "application/json",
            ...(responseSchema ? { responseSchema } : {}),
            thinkingConfig: { thinkingLevel: "MEDIUM" },
          },
        }),
      },
      { fetchImpl, ...(sleepImpl ? { sleepImpl } : {}) },
    );
    return { response, payload: await response.json() };
  }
  if (provider === "cloudflare") {
    if (typeof accountId !== "string" || !/^[a-f0-9]{32}$/i.test(accountId)) {
      throw new Error("A valid CLOUDFLARE_ACCOUNT_ID is required for Workers AI.");
    }
    const response = await fetchImpl(
      "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify({
          model: CLOUDFLARE_FREE_MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: inputText },
          ],
          temperature: 0.15,
          max_tokens: maxOutputTokens,
        }),
      },
    );
    const raw = await response.json();
    if (!response.ok) {
      const detail = Array.isArray(raw?.errors) ? raw.errors[0] : raw?.error;
      return {
        response,
        payload: { error: {
          message: detail?.message || raw?.message || "Cloudflare Workers AI request failed (" + response.status + ")",
          code: detail?.code || detail?.error_code || "CLOUDFLARE_ERROR",
        } },
      };
    }
    const choice = raw?.choices?.[0];
    const usage = raw?.usage || {};
    // Some compatible responses omit usage. Reconcile conservatively rather
    // than allowing a successful model call to become an unaccounted run.
    const reportedPromptTokens = Number(usage.prompt_tokens);
    const reportedOutputTokens = Number(usage.completion_tokens);
    const promptTokens = Number.isSafeInteger(reportedPromptTokens) && reportedPromptTokens > 0
      ? reportedPromptTokens
      : new TextEncoder().encode(systemPrompt + "\\n" + inputText).byteLength;
    const outputTokens = Number.isSafeInteger(reportedOutputTokens) && reportedOutputTokens >= 0
      ? reportedOutputTokens
      : maxOutputTokens;
    return {
      response,
      payload: {
        candidates: [{
          finishReason: choice?.finish_reason === "length" ? "MAX_TOKENS" : String(choice?.finish_reason || "unknown").toUpperCase(),
          content: { parts: [{ text: typeof choice?.message?.content === "string" ? choice.message.content : "" }] },
        }],
        usageMetadata: {
          promptTokenCount: promptTokens,
          candidatesTokenCount: outputTokens,
          totalTokenCount: Number(usage.total_tokens) || promptTokens + outputTokens,
        },
      },
    };
  }
  if (provider !== "groq") throw new Error("Unsupported Agent Team provider.");
  assertAgentRequestBudget({ provider, systemPrompt, inputText, maxOutputTokens });
  const response = await fetchImpl("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    body: JSON.stringify({
      model: GROQ_FREE_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: inputText },
      ],
      temperature: 0.15,
      max_completion_tokens: maxOutputTokens,
      reasoning_effort: reasoningEffort,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  const raw = await response.json();
  if (!response.ok) {
    return {
      response,
      payload: { error: { message: raw?.error?.message || raw?.message || "Groq request failed (" + response.status + ")", status: raw?.error?.code || raw?.error?.type || "GROQ_ERROR" } },
    };
  }
  const choice = raw?.choices?.[0];
  const usage = raw?.usage || {};
  const promptTokens = Number(usage.prompt_tokens) || 0;
  const outputTokens = Number(usage.completion_tokens) || 0;
  return {
    response,
    payload: {
      candidates: [{
        finishReason: choice?.finish_reason === "length" ? "MAX_TOKENS" : String(choice?.finish_reason || "unknown").toUpperCase(),
        content: { parts: [{ text: typeof choice?.message?.content === "string" ? choice.message.content : "" }] },
      }],
      usageMetadata: {
        promptTokenCount: promptTokens,
        candidatesTokenCount: outputTokens,
        totalTokenCount: Number(usage.total_tokens) || promptTokens + outputTokens,
      },
    },
  };
}
