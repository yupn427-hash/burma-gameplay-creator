import { createHash } from "node:crypto";

export const AGENT_HANDOFF_TIMEOUT_MS = 120_000;
export const AGENT_HANDOFF_MAX_ATTEMPTS = 1;
export const AGENT_TASK_MAX_ATTEMPTS = 4;

const AGENTS = new Set([
  "task_request", "owner", "chief", "developer", "qa", "security",
  "research", "product_design", "database", "devops", "performance",
  "app_audit", "validation",
]);
const dispatchedKeys = new Set();

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value, expected) {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === expected.length && actual.every((key, index) => key === wanted[index]);
}

function buildIdempotencyKey({ task_id, attempt, source_agent, target_agent }) {
  const identity = JSON.stringify({ task_id, attempt, source_agent, target_agent });
  return createHash("sha256").update(identity, "utf8").digest("hex");
}

export function createAgentHandoff({
  task_id,
  run_id,
  attempt,
  source_agent,
  target_agent,
  audit_report_sha256,
  owner_approval,
  repository_owner,
  actor,
} = {}) {
  if (typeof task_id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,127}$/.test(task_id)) {
    throw new Error("Handoff task_id is missing or invalid.");
  }
  if (!/^\d+$/.test(String(run_id ?? "")) || Number(run_id) < 1) {
    throw new Error("Handoff run_id must be a positive numeric workflow run ID.");
  }
  if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > AGENT_TASK_MAX_ATTEMPTS) {
    throw new Error("Handoff attempt must be between 1 and " + AGENT_TASK_MAX_ATTEMPTS + ".");
  }
  if (!AGENTS.has(source_agent) || !AGENTS.has(target_agent)) {
    throw new Error("Handoff source_agent or target_agent is unknown.");
  }
  if (source_agent === "app_audit" && target_agent !== "owner") {
    throw new Error("App Audit is report-only and may hand off only to the Owner.");
  }
  if (source_agent === "owner" && target_agent !== "chief") {
    throw new Error("Owner-approved tasks must enter the Agent Team through Chief.");
  }

  const handoff = {
    schema_version: 1,
    task_id,
    run_id: String(run_id),
    attempt,
    source_agent,
    target_agent,
    idempotency_key: buildIdempotencyKey({ task_id, attempt, source_agent, target_agent }),
  };

  if (audit_report_sha256 !== undefined) {
    if (source_agent !== "owner" || target_agent !== "chief" ||
        typeof audit_report_sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(audit_report_sha256)) {
      throw new Error("An App Audit report must be converted into a new Owner-to-Chief task with an exact report SHA-256.");
    }
    if (!exactKeys(owner_approval, ["approved", "task_id", "report_sha256", "approved_by", "approved_at", "repository_owner"]) ||
        owner_approval.approved !== true || owner_approval.task_id !== task_id ||
        owner_approval.report_sha256 !== audit_report_sha256 ||
        typeof repository_owner !== "string" || !repository_owner.trim() ||
        typeof actor !== "string" || actor.toLowerCase() !== repository_owner.toLowerCase() ||
        typeof owner_approval.approved_by !== "string" ||
        owner_approval.approved_by.toLowerCase() !== repository_owner.toLowerCase() ||
        owner_approval.repository_owner !== repository_owner ||
        typeof owner_approval.approved_at !== "string" || !Number.isFinite(Date.parse(owner_approval.approved_at))) {
      throw new Error("App Audit report handoff requires a verifiable approval by the repository Owner for this exact task and report.");
    }
    handoff.audit_report_sha256 = audit_report_sha256;
    handoff.owner_approval = { ...owner_approval };
  } else if (owner_approval !== undefined || repository_owner !== undefined || actor !== undefined) {
    throw new Error("Owner approval metadata is allowed only when an exact App Audit report is attached.");
  }

  return validateAgentHandoff(handoff);
}

export function validateAgentHandoff(value) {
  const baseKeys = [
    "schema_version", "task_id", "run_id", "attempt", "source_agent",
    "target_agent", "idempotency_key",
  ];
  const hasAudit = isRecord(value) && Object.hasOwn(value, "audit_report_sha256");
  const expected = hasAudit
    ? [...baseKeys, "audit_report_sha256", "owner_approval"]
    : baseKeys;
  if (!exactKeys(value, expected) || value.schema_version !== 1 ||
      typeof value.task_id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,127}$/.test(value.task_id) ||
      !/^\d+$/.test(String(value.run_id)) || Number(value.run_id) < 1 ||
      !Number.isSafeInteger(value.attempt) || value.attempt < 1 || value.attempt > AGENT_TASK_MAX_ATTEMPTS ||
      !AGENTS.has(value.source_agent) || !AGENTS.has(value.target_agent) ||
      typeof value.idempotency_key !== "string" || !/^[a-f0-9]{64}$/.test(value.idempotency_key)) {
    throw new Error("Handoff envelope failed strict schema validation.");
  }
  if (value.source_agent === "app_audit" && value.target_agent !== "owner") {
    throw new Error("App Audit is report-only; direct Agent handoff is forbidden.");
  }
  if (value.source_agent === "owner" && value.target_agent !== "chief") {
    throw new Error("Owner-approved tasks must enter through Chief.");
  }
  if (hasAudit && (!/^[a-f0-9]{64}$/i.test(value.audit_report_sha256) ||
      !exactKeys(value.owner_approval, ["approved", "task_id", "report_sha256", "approved_by", "approved_at", "repository_owner"]) ||
      value.owner_approval.approved !== true || value.owner_approval.task_id !== value.task_id ||
      value.owner_approval.report_sha256 !== value.audit_report_sha256 ||
      typeof value.owner_approval.approved_by !== "string" || !value.owner_approval.approved_by.trim() ||
      typeof value.owner_approval.repository_owner !== "string" || !value.owner_approval.repository_owner.trim() ||
      value.owner_approval.approved_by.toLowerCase() !== value.owner_approval.repository_owner.toLowerCase() ||
      typeof value.owner_approval.approved_at !== "string" || !Number.isFinite(Date.parse(value.owner_approval.approved_at)))) {
    throw new Error("Handoff App Audit approval evidence is invalid.");
  }
  const expectedKey = buildIdempotencyKey(value);
  if (value.idempotency_key !== expectedKey) throw new Error("Handoff idempotency key does not match its task identity.");
  return value;
}

export async function executeAgentHandoff(handoff, execute, {
  timeoutMs = AGENT_HANDOFF_TIMEOUT_MS,
  registry = dispatchedKeys,
} = {}) {
  validateAgentHandoff(handoff);
  if (typeof execute !== "function") throw new Error("Handoff execution callback is required.");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > AGENT_HANDOFF_TIMEOUT_MS) {
    throw new Error("Handoff timeout must be between 1 and " + AGENT_HANDOFF_TIMEOUT_MS + " milliseconds.");
  }
  if (!(registry instanceof Set)) throw new Error("Handoff idempotency registry must be a Set.");
  if (registry.has(handoff.idempotency_key)) {
    throw new Error("Duplicate Agent handoff blocked by idempotency key.");
  }
  registry.add(handoff.idempotency_key);

  const controller = new AbortController();
  let timeout;
  try {
    const timedOut = new Promise((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort(new Error("Agent handoff timed out."));
        reject(new Error("Agent handoff exceeded its " + timeoutMs + " ms timeout; automatic retry is disabled for this handoff."));
      }, timeoutMs);
    });
    const result = await Promise.race([
      Promise.resolve().then(() => execute({ signal: controller.signal, handoff })),
      timedOut,
    ]);
    return result;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
