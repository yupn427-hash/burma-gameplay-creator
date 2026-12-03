const encoder = new TextEncoder();

function requirePositiveSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(label + " must be a positive safe integer.");
  }
}

function requireNonNegativePostgresInteger(value, label, allowZero = true) {
  const minimum = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(value) || value < minimum || value > 2147483647) {
    throw new Error(label + " must be a PostgreSQL integer in the allowed range.");
  }
}

function normalizeBaseUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Shared quota ledger is required: SUPABASE_URL is missing.");
  }
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error("SUPABASE_URL must be a valid URL."); }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
    throw new Error("SUPABASE_URL must use HTTPS.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("SUPABASE_URL must not contain credentials, query parameters or fragments.");
  }
  return parsed.toString().replace(/\/$/, "");
}

/**
 * Service-role-only client for the atomic Postgres quota RPCs.
 * The key is never included in errors or logs. Network failures leave
 * reservations active until the database lease expires, which is conservative.
 */
export function createSupabaseQuotaLedger({
  url = process.env.SUPABASE_URL,
  serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  fetchImpl = fetch,
} = {}) {
  const baseUrl = normalizeBaseUrl(url);
  if (typeof serviceRoleKey !== "string" || !serviceRoleKey.trim()) {
    throw new Error("Shared quota ledger is required: SUPABASE_SERVICE_ROLE_KEY is missing.");
  }
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");

  async function rpc(name, args) {
    let response;
    try {
      const headers = {
        "content-type": "application/json",
        apikey: serviceRoleKey,
      };
      // Supabase's new sb_secret_* keys are opaque API keys, not JWTs.
      // Sending one as Authorization: Bearer causes Invalid JWT. Legacy
      // service_role keys are JWTs and still need the bearer role claim.
      if (!serviceRoleKey.startsWith("sb_secret_")) {
        headers.authorization = "Bearer " + serviceRoleKey;
      }
      response = await fetchImpl(baseUrl + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers,
        body: JSON.stringify(args),
      });
    } catch {
      throw new Error("Shared quota ledger is unreachable; Gemini request was not authorized.");
    }
    if (!response || response.ok !== true) {
      const status = Number.isInteger(response?.status) ? response.status : 0;
      throw new Error("Shared quota ledger rejected the operation (HTTP " + status + "); Gemini request was not authorized.");
    }
    let payload;
    try { payload = await response.json(); } catch {
      throw new Error("Shared quota ledger returned an invalid response; Gemini request was not authorized.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Shared quota ledger returned an invalid response; Gemini request was not authorized.");
    }
    return payload;
  }

  return Object.freeze({
    async reserve({ idempotencyKey, runId, callId, inputText, reservedOutputTokens }) {
      if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 200) {
        throw new Error("A valid shared quota idempotency key is required.");
      }
      if (typeof runId !== "string" || !runId || runId.length > 100) throw new Error("A valid GitHub run ID is required.");
      if (typeof callId !== "string" || !callId || callId.length > 160) throw new Error("A valid model call ID is required.");
      if (typeof inputText !== "string" || !inputText.length) throw new Error("Model input must be provided for quota estimation.");
      requirePositiveSafeInteger(reservedOutputTokens, "reservedOutputTokens");
      // One token per UTF-8 byte is deliberately conservative for multilingual prompts.
      const estimatedInputTokens = encoder.encode(inputText).byteLength;
      requirePositiveSafeInteger(estimatedInputTokens, "estimatedInputTokens");
      if (estimatedInputTokens + reservedOutputTokens > 200000) {
        throw new Error("Shared TPM reservation exceeds the conservative per-minute cap; Gemini request was not made.");
      }
      const result = await rpc("reserve_agent_quota", {
        p_idempotency_key: idempotencyKey,
        p_run_id: runId,
        p_call_id: callId,
        p_estimated_input_tokens: estimatedInputTokens,
        p_reserved_output_tokens: reservedOutputTokens,
      });
      if (typeof result.reservation_id !== "string" || !result.reservation_id || result.status !== "reserved") {
        throw new Error("Shared quota ledger did not confirm an active reservation; Gemini request was not authorized.");
      }
      return Object.freeze({ reservationId: result.reservation_id, estimatedInputTokens });
    },

    async complete(reservationId, usageMetadata) {
      if (typeof reservationId !== "string" || !reservationId) throw new Error("A reservation ID is required.");
      const promptTokens = usageMetadata?.promptTokenCount;
      const outputTokens = usageMetadata?.candidatesTokenCount;
      requireNonNegativePostgresInteger(promptTokens, "usageMetadata.promptTokenCount", false);
      requireNonNegativePostgresInteger(outputTokens, "usageMetadata.candidatesTokenCount", true);
      const componentTotal = promptTokens + outputTokens;
      const totalTokens = usageMetadata.totalTokenCount ?? componentTotal;
      if (!Number.isSafeInteger(totalTokens) || totalTokens < componentTotal) {
        throw new Error("Gemini usageMetadata token totals are inconsistent; reservation remains conservative.");
      }
      const result = await rpc("complete_agent_quota", {
        p_reservation_id: reservationId,
        p_prompt_tokens: promptTokens,
        p_output_tokens: outputTokens,
        p_total_tokens: totalTokens,
      });
      if (result.reservation_id !== reservationId || result.status !== "completed") {
        throw new Error("Shared quota ledger did not confirm usage reconciliation.");
      }
      return { promptTokens, outputTokens, totalTokens };
    },

    async fail(reservationId, failureCode) {
      if (typeof reservationId !== "string" || !reservationId) throw new Error("A reservation ID is required.");
      const safeCode = String(failureCode || "provider_error")
        .toLowerCase().replace(/[^a-z0-9_:-]/g, "_").slice(0, 64) || "provider_error";
      const result = await rpc("fail_agent_quota", {
        p_reservation_id: reservationId,
        p_failure_code: safeCode,
      });
      if (result.reservation_id !== reservationId || result.status !== "failed") {
        throw new Error("Shared quota ledger did not confirm failure accounting.");
      }
    },
  });
}
