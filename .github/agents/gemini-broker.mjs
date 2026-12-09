import { createHash } from "node:crypto";

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const stableStringify = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
};

const isPositiveInt = (v) => Number.isSafeInteger(Number(v)) && Number(v) >= 1;
const isRequestId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);

export function validateBrokerRequest(request, opts) {
  const allowedModels = opts?.allowedModels || ["gemini-3.5-flash-lite"];
  const maxPromptBytes = opts?.maxPromptBytes || 100000;
  const maxOutputTokens = opts?.maxOutputTokens || 8192;
  if (!request || typeof request !== "object" || Array.isArray(request)) throw new Error("Broker request must be a JSON object.");
  if (!isRequestId(request.request_id)) throw new Error("Broker request request_id is invalid.");
  if (!isPositiveInt(request.execution_run_id)) throw new Error("Broker request execution_run_id is invalid.");
  if (!isPositiveInt(request.root_run_id)) throw new Error("Broker request root_run_id is invalid.");
  // Contract: source_run_attempt is REQUIRED. Runtime validates it against SOURCE_RUN_ATTEMPT env.
  if (request.source_run_attempt === undefined) throw new Error("Broker request source_run_attempt is missing.");
  if (!isPositiveInt(request.source_run_attempt)) throw new Error("Broker request source_run_attempt is invalid.");
  if (typeof request.model !== "string" || !allowedModels.includes(request.model)) throw new Error("Broker request model is not allowed.");
  if (!request.payload || typeof request.payload !== "object" || Array.isArray(request.payload)) throw new Error("Broker request payload must be a JSON object.");
  if (!request.response_schema || typeof request.response_schema !== "object" || Array.isArray(request.response_schema)) throw new Error("Broker request response_schema must be a JSON object.");
  const promptBytes = Buffer.byteLength(stableStringify(request.payload), "utf8");
  if (promptBytes > maxPromptBytes) throw new Error("Broker request payload exceeds max prompt bytes.");
  if (request.max_output_tokens !== undefined) {
    if (!isPositiveInt(request.max_output_tokens) || Number(request.max_output_tokens) > maxOutputTokens) throw new Error("Broker request max_output_tokens is invalid.");
  }
  return true;
}

export function validateLedgerRecord(record, id) {
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("Ledger record must be a JSON object.");
  if (record.request_id !== id) throw new Error("Ledger record request_id mismatch.");
  if (!["RESERVED", "COMPLETED", "INDETERMINATE"].includes(record.status)) throw new Error("Ledger record status is invalid.");
  if (!isPositiveInt(record.broker_run_id)) throw new Error("Ledger record broker_run_id is invalid.");
  if (typeof record.reserved_at !== "string" || record.reserved_at.length === 0) throw new Error("Ledger record reserved_at is invalid.");
  if (!isPositiveInt(record.execution_run_id)) throw new Error("Ledger record execution_run_id is invalid.");
  if (!isPositiveInt(record.root_run_id)) throw new Error("Ledger record root_run_id is invalid.");
  if (record.source_run_attempt !== undefined && !isPositiveInt(record.source_run_attempt)) throw new Error("Ledger record source_run_attempt is invalid.");
  if (record.status === "COMPLETED") {
    if (typeof record.response_artifact_name !== "string" || record.response_artifact_name.length === 0) throw new Error("COMPLETED ledger record response_artifact_name is invalid.");
    if (!/^[a-f0-9]{64}$/i.test(record.response_sha256 || "")) throw new Error("COMPLETED ledger record response_sha256 is invalid.");
    if (typeof record.completed_at !== "string" || record.completed_at.length === 0) throw new Error("COMPLETED ledger record completed_at is invalid.");
  }
  if (record.status === "INDETERMINATE") {
    if (typeof record.reason !== "string" || record.reason.length === 0) throw new Error("INDETERMINATE ledger record reason is invalid.");
  }
  return record;
}

export function classifyExistingReservation(current, ctx) {
  if (!current || typeof current !== "object") throw new Error("Classification requires a ledger record.");
  if (current.status === "COMPLETED") {
    if (!ctx?.responseArtifactExists) return { action: "REJECT", reason: "COMPLETED response artifact missing." };
    if (ctx.responseArtifactSha256 !== current.response_sha256) return { action: "REJECT", reason: "COMPLETED response hash mismatch." };
    return { action: "REUSE_RESPONSE" };
  }
  if (current.status === "RESERVED") return { action: "REJECT", reason: "Reservation is still RESERVED." };
  if (current.status === "INDETERMINATE") return { action: "REJECT", reason: "Request is terminal INDETERMINATE." };
  return { action: "REJECT", reason: "Unknown ledger status." };
}

export function createReservationRecord(request, ctx) {
  validateBrokerRequest(request, { allowedModels: ["gemini-3.5-flash-lite"], maxPromptBytes: 100000, maxOutputTokens: 8192 });
  if (!isPositiveInt(ctx?.broker_run_id)) throw new Error("Reservation broker_run_id is invalid.");
  return {
    request_id: request.request_id,
    status: "RESERVED",
    broker_run_id: Number(ctx.broker_run_id),
    reserved_at: ctx.reserved_at,
    execution_run_id: Number(request.execution_run_id),
    root_run_id: Number(request.root_run_id),
    source_run_attempt: Number(request.source_run_attempt),
    model: request.model,
    request_payload_sha256: sha256(stableStringify(request.payload)),
  };
}

export function createCompletedRecord(current, ctx) {
  if (!current || current.status !== "RESERVED") throw new Error("Completion requires a RESERVED record.");
  if (typeof ctx?.response_artifact_name !== "string" || ctx.response_artifact_name.length === 0) throw new Error("Completed response_artifact_name is invalid.");
  if (!/^[a-f0-9]{64}$/i.test(ctx?.response_sha256 || "")) throw new Error("Completed response_sha256 is invalid.");
  return { ...current, status: "COMPLETED", completed_at: ctx.completed_at, response_artifact_name: ctx.response_artifact_name, response_sha256: ctx.response_sha256 };
}

export function createIndeterminateRecord(current, reason) {
  if (!current || current.status !== "RESERVED") throw new Error("Indeterminate requires a RESERVED record.");
  if (typeof reason !== "string" || reason.length === 0) throw new Error("Indeterminate reason is invalid.");
  return { ...current, status: "INDETERMINATE", reason: String(reason).slice(0, 500), indeterminate_at: new Date().toISOString() };
}

export function validateGeminiResponse(payload, responseSchema) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Gemini response must be a JSON object.");
  const candidates = payload.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) throw new Error("Gemini response has no candidates.");
  const first = candidates[0];
  const text = first?.content?.parts?.[0]?.text;
  if (typeof text !== "string" || text.length === 0) throw new Error("Gemini response has no text.");
  // Schema check is structural only here. Runtime already enforces schema presence.
  if (responseSchema && typeof responseSchema !== "object") throw new Error("Response schema is invalid.");
  return true;
}

export function createResponseArtifact(request, responsePayload, ctx) {
  validateBrokerRequest(request, { allowedModels: ["gemini-3.5-flash-lite"], maxPromptBytes: 100000, maxOutputTokens: 8192 });
  validateGeminiResponse(responsePayload, request.response_schema);
  const responseText = responsePayload.candidates[0].content.parts[0].text;
  const body = {
    request_id: request.request_id,
    root_run_id: Number(request.root_run_id),
    execution_run_id: Number(request.execution_run_id),
    source_run_attempt: Number(request.source_run_attempt),
    model: request.model,
    request_payload_sha256: sha256(stableStringify(request.payload)),
    response_text: responseText,
    response_sha256: sha256(responseText),
    created_at: ctx?.created_at || new Date().toISOString(),
  };
  const artifactSha = sha256(stableStringify(body));
  return { ...body, artifact_sha256: artifactSha };
}
