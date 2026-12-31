import { fetchGeminiWithRetry, getGeminiRetryDelaySeconds } from "./gemini-request.mjs";
export const GROQ_FREE_MODEL = "openai/gpt-oss-120b";
export const CLOUDFLARE_FREE_MODEL = "@cf/zai-org/glm-4.7-flash";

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
    const apiKey = env.CLOUDFLARE_AI_API_TOKEN;
    const accountId = env.CLOUDFLARE_ACCOUNT_ID;
    if (typeof apiKey !== "string" || !apiKey) throw new Error("Missing CLOUDFLARE_AI_API_TOKEN repository secret.");
    if (typeof accountId !== "string" || !/^[a-f0-9]{32}$/i.test(accountId)) {
      throw new Error("CLOUDFLARE_ACCOUNT_ID repository variable must be a 32-character hexadecimal account ID.");
    }
    return Object.freeze({ provider, model: CLOUDFLARE_FREE_MODEL, apiKey, accountId });
  }
  throw new Error("AGENT_PROVIDER must be gemini, groq, or cloudflare.");
}

/** Return a Gemini-shaped response payload so the existing validators stay shared. */
export async function fetchAgentModel({
  provider, model, apiKey, accountId, systemPrompt, inputText,
  responseSchema, reasoningEffort = "medium", jsonMode = provider === "gemini", maxOutputTokens, fetchImpl = fetch, sleepImpl, signal,
  fallbackProvider, fallbackModel, fallbackApiKey, fallbackAccountId, fallbackInputText,
}) {
  if (provider === "gemini") {
    const response = await fetchGeminiWithRetry(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: inputText }] }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: "application/json",
            ...(responseSchema ? { responseSchema } : {}),
            thinkingConfig: { thinkingLevel: "MEDIUM" },
            ...(Number.isInteger(maxOutputTokens) && maxOutputTokens > 0 ? { maxOutputTokens } : {}),
          },
        }),
      },
      { fetchImpl, ...(sleepImpl ? { sleepImpl } : {}) },
    );
    const payload = await response.json();
    if (!response.ok && [429, 503].includes(Number(response.status))
        && fallbackProvider === "groq" && typeof fallbackApiKey === "string" && fallbackApiKey) {
      const fallback = await fetchAgentModel({
        provider: "groq",
        model: fallbackModel || GROQ_FREE_MODEL,
        apiKey: fallbackApiKey,
        systemPrompt,
        inputText: typeof fallbackInputText === "string" && fallbackInputText.trim() ? fallbackInputText : inputText,
        reasoningEffort: "low",
        jsonMode: true,
        fetchImpl,
        sleepImpl,
        signal,
      });
      return {
        ...fallback,
        fallbackFrom: "gemini",
        primaryStatus: Number(response.status),
        primaryError: String(payload?.error?.message || "Gemini HTTP " + response.status).slice(0, 500),
      };
    }
    return { response, payload, provider: "gemini", retryDelaySeconds: getGeminiRetryDelaySeconds(response, payload) };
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
        signal,
        body: JSON.stringify({
          model: CLOUDFLARE_FREE_MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: inputText },
          ],
          temperature: 0.15,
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
      : new TextEncoder().encode(systemPrompt + "\n" + inputText).byteLength;
    const responseText = typeof choice?.message?.content === "string" ? choice.message.content : "";
    const outputTokens = Number.isSafeInteger(reportedOutputTokens) && reportedOutputTokens >= 0
      ? reportedOutputTokens
      : new TextEncoder().encode(responseText).byteLength;
    return {
      response,
      provider: "cloudflare",
      payload: {
        candidates: [{
          finishReason: choice?.finish_reason === "length" ? "MAX_TOKENS" : String(choice?.finish_reason || "unknown").toUpperCase(),
          content: { parts: [{ text: responseText }] },
        }],
        usageMetadata: {
          promptTokenCount: promptTokens,
          candidatesTokenCount: outputTokens,
          totalTokenCount: Number(usage.total_tokens) || promptTokens + outputTokens,
          ...(!(Number.isSafeInteger(reportedPromptTokens) && reportedPromptTokens > 0 && Number.isSafeInteger(reportedOutputTokens) && reportedOutputTokens >= 0)
            ? { usageEstimated: true } : {}),
        },
      },
    };
  }
  if (provider !== "groq") throw new Error("Unsupported Agent Team provider.");
  const groqUrl = "https://api.groq.com/openai/v1/chat/completions";
  const groqOptions = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    signal,
    body: JSON.stringify({
      model: GROQ_FREE_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: inputText },
      ],
      temperature: 0.15,
      reasoning_effort: reasoningEffort,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  };
  let response = await fetchImpl(groqUrl, groqOptions);
  if (Number(response?.status) === 429) {
    const retryAfter = response.headers?.get?.("retry-after");
    let delayMs = 5000;
    if (typeof retryAfter === "string" && retryAfter.trim()) {
      const value = retryAfter.trim();
      if (/^\d+(?:\.\d+)?$/.test(value)) {
        delayMs = Math.max(0, Number(value) * 1000);
      } else {
        const retryAt = Date.parse(value);
        if (Number.isFinite(retryAt)) delayMs = Math.max(0, retryAt - Date.now());
      }
    }
    const sleep = sleepImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    await sleep(delayMs);
    response = await fetchImpl(groqUrl, groqOptions);
  }
  const raw = await response.json();
  if (!response.ok) {
    return {
      response,
      provider: "groq",
      payload: { error: { message: raw?.error?.message || raw?.message || "Groq request failed (" + response.status + ")", status: raw?.error?.code || raw?.error?.type || "GROQ_ERROR" } },
    };
  }
  const choice = raw?.choices?.[0];
  const usage = raw?.usage || {};
  const promptTokens = Number(usage.prompt_tokens) || new TextEncoder().encode(systemPrompt + "\n" + inputText).byteLength;
  const outputTokens = Number(usage.completion_tokens) || new TextEncoder().encode(typeof choice?.message?.content === "string" ? choice.message.content : "").byteLength;
  return {
    response,
    provider: "groq",
    payload: {
      candidates: [{
        finishReason: choice?.finish_reason === "length" ? "MAX_TOKENS" : String(choice?.finish_reason || "unknown").toUpperCase(),
        content: { parts: [{ text: typeof choice?.message?.content === "string" ? choice.message.content : "" }] },
      }],
      usageMetadata: {
        promptTokenCount: promptTokens,
        candidatesTokenCount: outputTokens,
        totalTokenCount: Number(usage.total_tokens) || promptTokens + outputTokens,
        ...(!(Number(usage.prompt_tokens) > 0 && Number(usage.completion_tokens) >= 0)
          ? { usageEstimated: true } : {}),
      },
    },
  };
}
