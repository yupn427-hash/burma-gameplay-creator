import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const LEDGER_BRANCH = "agent-broker-ledger";
const MAX_LEDGER_WRITE_ATTEMPTS = 5;
const LEDGER_RETRY_BASE_DELAY_MS = 500;
const RESPONSE_DIR = "/tmp/gemini-broker-response";
const ALLOWED_GEMINI_MODELS = ["gemini-3.5-flash-lite"];
const MAX_PROMPT_BYTES = 100000;
const MAX_OUTPUT_TOKENS = 8192;
const REQUEST_ARTIFACT_PREFIX = "gemini-broker-request-";
const RESPONSE_ARTIFACT_PREFIX = "gemini-broker-response-";

const requiredEnv = (name) => {
  const value = process.env[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(\`Required environment variable is missing: \${name}\`);
  }
  return value;
};

const RECOVERY_DIR = path.join(requiredEnv("RUNNER_TEMP"), "gemini-broker-recovery");

const positiveIntegerEnv = (name) => {
  const value = requiredEnv(name);
  if (!/^[1-9]\d*$/.test(value)) throw new Error(\`\${name} must be a positive integer.\`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(\`\${name} exceeds the safe integer range.\`);
  return parsed;
};

const getRepository = () => {
  const value = requiredEnv("GITHUB_REPOSITORY");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) {
    throw new Error("GITHUB_REPOSITORY has an invalid format.");
  }
  return value;
};

const getRequestId = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new Error("Ledger request ID has an invalid format.");
  }
  return value;
};

const getLedgerPath = (requestId) => \`requests/\${getRequestId(requestId)}.json\`;
const getLedgerApiPath = (requestId) => \`repos/\${getRepository()}/contents/\${getLedgerPath(requestId)}\`;

const parseJson = (value, label) => {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(\`\${label} contains invalid JSON.\`);
  }
};

const rawSha256 = (value) => createHash("sha256").update(value).digest("hex");

const stableStringify = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return \`[\${value.map(stableStringify).join(",")}]\`;
  const keys = Object.keys(value).sort();
  return \`{\${keys.map((k) => \`\${JSON.stringify(k)}:\${stableStringify(value[k])}\`).join(",")}}\`;
};

const recordsEqual = (left, right, sha256) => {
  if (left === null || right === null) return left === right;
  return sha256(stableStringify(left)) === sha256(stableStringify(right));
};

const runGh = (args, input) => {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      input,
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 10 * 1024 * 1024
    });
  } catch (error) {
    const stderr = String(error?.stderr || "");
    const stdout = String(error?.stdout || "");
    const diagnostic = \`\${stderr}\n\${stdout}\`;
    const failure = new Error("GitHub CLI request failed.");
    failure.isNotFound = /\\bHTTP 404\\b|\\b404 Not Found\\b|\\bNot Found \\(HTTP 404\\)/i.test(diagnostic);
    failure.isConflict = /\\bHTTP 409\\b|\\b409 Conflict\\b|\\bConflict \\(HTTP 409\\)/i.test(diagnostic);
    failure.isAlreadyExists = /\\bHTTP 422\\b|\\bReference already exists\\b|\\balready exists\\b/i.test(diagnostic);
    failure.isArtifactNotFound = /no artifact|artifact not found|no artifacts found|artifact.*does not exist/i.test(diagnostic);
    failure.diagnostic = diagnostic.slice(0, 2000);
    throw failure;
  }
};

const loadBrokerModules = async () => {
  const workspace = requiredEnv("GITHUB_WORKSPACE");
  const brokerPath = pathToFileURL(path.join(workspace, ".github/agents/gemini-broker.mjs")).href;
  const requestPath = pathToFileURL(path.join(workspace, ".github/agents/gemini-request.mjs")).href;
  const broker = await import(brokerPath);
  const requestModule = await import(requestPath);
  const requiredBrokerExports = [
    "validateBrokerRequest",
    "validateLedgerRecord",
    "classifyExistingReservation",
    "createReservationRecord",
    "createCompletedRecord",
    "createIndeterminateRecord",
    "createResponseArtifact",
    "validateGeminiResponse",
    "sha256"
  ];
  for (const exportName of requiredBrokerExports) {
    if (typeof broker[exportName] !== "function") {
      throw new Error(\`Required broker export is missing: \${exportName}\`);
    }
  }
  if (typeof requestModule.fetchGeminiWithRetry !== "function") {
    throw new Error("fetchGeminiWithRetry export is missing.");
  }
  return { broker, fetchGeminiWithRetry: requestModule.fetchGeminiWithRetry };
};

const getBrokerModule = async () => {
  const { broker } = await loadBrokerModules();
  return broker;
};

const decodeLedgerResponse = (response) => {
  if (!response || typeof response.content !== "string" || typeof response.sha !== "string" || response.sha.length === 0) {
    throw new Error("GitHub returned invalid ledger file metadata.");
  }
  const normalizedBase64 = response.content.replace(/\s/g, "");
  if (
    normalizedBase64.length === 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(normalizedBase64)
  ) {
    throw new Error("Ledger file contains invalid Base64 content.");
  }
  const raw = Buffer.from(normalizedBase64, "base64");
  const text = raw.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(raw)) throw new Error("Ledger file is not valid UTF-8.");
  return { record: parseJson(text, "Ledger record"), fileSha: response.sha };
};

async function ensureLedgerBranch() {
  const repository = getRepository();
  const baseSha = requiredEnv("GITHUB_SHA");
  if (!/^[a-f0-9]{40,64}$/i.test(baseSha)) throw new Error("GITHUB_SHA is not a valid Git commit SHA.");
  const refPath = \`repos/\${repository}/git/ref/heads/\${LEDGER_BRANCH}\`;
  try {
    runGh(["api", refPath]);
    return;
  } catch (error) {
    if (!error.isNotFound) {
      throw new Error(\`Unable to inspect ledger branch; refusing to continue. \${error.diagnostic || error.message}\`);
    }
  }
  try {
    runGh([
      "api",
      "--method",
      "POST",
      \`repos/\${repository}/git/refs\`,
      "-f",
      \`ref=refs/heads/\${LEDGER_BRANCH}\`,
      "-f",
      \`sha=\${baseSha}\`
    ]);
  } catch (error) {
    if (!error.isAlreadyExists && !error.isConflict) {
      throw new Error(\`Ledger branch creation failed; refusing to continue. \${error.diagnostic || error.message}\`);
    }
  }
  try {
    runGh(["api", refPath]);
  } catch (error) {
    throw new Error(\`Ledger branch creation could not be verified; refusing to continue. \${error.diagnostic || error.message}\`);
  }
}

async function readLedgerFile(requestId) {
  const broker = await getBrokerModule();
  const id = getRequestId(requestId);
  let output;
  try {
    output = runGh(["api", getLedgerApiPath(id), "-f", \`ref=\${LEDGER_BRANCH}\`]);
  } catch (error) {
    if (error.isNotFound) return null;
    throw new Error("Unable to read ledger file; refusing to assume it is missing.");
  }
  const response = parseJson(output, "GitHub ledger API response");
  const decoded = decodeLedgerResponse(response);
  const validated = broker.validateLedgerRecord(decoded.record, id);
  return { record: validated, fileSha: decoded.fileSha };
}

async function ledgerGet(requestId) {
  const result = await readLedgerFile(requestId);
  return result === null ? null : result.record;
}

async function ledgerPut(requestId, nextRecord, expectedRecord) {
  const broker = await getBrokerModule();
  const id = getRequestId(requestId);
  const apiPath = getLedgerApiPath(id);
  if (!nextRecord || typeof nextRecord !== "object" || Array.isArray(nextRecord) || nextRecord.request_id !== id) {
    throw new Error("Next ledger record has an invalid request identity.");
  }
  broker.validateLedgerRecord(nextRecord, id);
  if (expectedRecord !== null) {
    if (!expectedRecord || typeof expectedRecord !== "object" || Array.isArray(expectedRecord) || expectedRecord.request_id !== id) {
      throw new Error("Expected ledger record is invalid.");
    }
    broker.validateLedgerRecord(expectedRecord, id);
  }
  for (let attempt = 1; attempt <= MAX_LEDGER_WRITE_ATTEMPTS; attempt += 1) {
    const current = await readLedgerFile(id);
    const currentRecord = current?.record ?? null;
    if (recordsEqual(currentRecord, nextRecord, broker.sha256)) return currentRecord;
    if (!recordsEqual(currentRecord, expectedRecord, broker.sha256)) {
      throw new Error("Ledger expected-state verification failed; refusing to overwrite.");
    }
    const body = {
      message: \`broker: update request \${id}\`,
      content: Buffer.from(\`\${JSON.stringify(nextRecord, null, 2)}\n\`, "utf8").toString("base64"),
      branch: LEDGER_BRANCH
    };
    if (current !== null) body.sha = current.fileSha;
    try {
      runGh(["api", "--method", "PUT", apiPath, "--input", "-"], JSON.stringify(body));
      const verified = await readLedgerFile(id);
      if (verified === null || !recordsEqual(verified.record, nextRecord, broker.sha256)) {
        throw new Error("Ledger write verification failed; refusing to continue.");
      }
      return verified.record;
    } catch (error) {
      if (!error.isConflict || attempt === MAX_LEDGER_WRITE_ATTEMPTS) {
        throw new Error("Ledger write failed or conflicted; refusing to continue.");
      }
      await delay(LEDGER_RETRY_BASE_DELAY_MS * attempt);
    }
  }
  throw new Error("Ledger write retry limit reached.");
}

const responseArtifactName = (executionRunId, id) => \`\${RESPONSE_ARTIFACT_PREFIX}\${executionRunId}-\${id}\`;
const requestArtifactName = (id) => \`\${REQUEST_ARTIFACT_PREFIX}\${id}\`;

const resetDirectory = (directory) => {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
};

const writeRuntimeOutput = (name, value) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Invalid GitHub output name.");
  const output = String(value);
  if (/[\r\n]/.test(output)) throw new Error("GitHub output value must be a single line.");
  appendFileSync(requiredEnv("GITHUB_OUTPUT"), \`\${name}=\${output}\n\`, "utf8");
};

const readBrokerRequest = async () => {
  const { broker } = await loadBrokerModules();
  const id = getRequestId(requiredEnv("REQUEST_ID"));
  const sourceRunId = positiveIntegerEnv("SOURCE_RUN_ID");
  const sourceRunAttempt = positiveIntegerEnv("SOURCE_RUN_ATTEMPT");
  const requestFile = requiredEnv("REQUEST_FILE");
  const rawBytes = readFileSync(requestFile);
  const expectedRawHash = requiredEnv("REQUEST_ARTIFACT_SHA256");
  if (!/^[a-f0-9]{64}$/i.test(expectedRawHash)) throw new Error("REQUEST_ARTIFACT_SHA256 is invalid.");
  if (rawSha256(rawBytes) !== expectedRawHash.toLowerCase()) throw new Error("Request artifact raw bytes SHA256 mismatch.");
  let request;
  try {
    request = JSON.parse(rawBytes.toString("utf8"));
  } catch {
    throw new Error("Request artifact contains invalid JSON.");
  }
  broker.validateBrokerRequest(request, {
    allowedModels: ALLOWED_GEMINI_MODELS,
    maxPromptBytes: MAX_PROMPT_BYTES,
    maxOutputTokens: MAX_OUTPUT_TOKENS
  });
  if (request.request_id !== id) throw new Error("Request ID does not match workflow input.");
  if (Number(request.execution_run_id) !== sourceRunId) throw new Error("Request execution run ID mismatch.");
  if (request.source_run_attempt === undefined) {
    throw new Error("Export Contract gap: request.source_run_attempt is missing; caller/broker must provide it for provenance validation.");
  }
  if (!Number.isSafeInteger(Number(request.source_run_attempt)) || Number(request.source_run_attempt) < 1) {
    throw new Error("Request source_run_attempt is invalid.");
  }
  if (Number(request.source_run_attempt) !== sourceRunAttempt) throw new Error("Request source run attempt mismatch.");
  if (!Number.isSafeInteger(Number(request.root_run_id)) || Number(request.root_run_id) < 1) {
    throw new Error("Request root run ID is invalid.");
  }
  if (typeof request.model !== "string" || !ALLOWED_GEMINI_MODELS.includes(request.model)) {
    throw new Error("Request model is not allowed.");
  }
  if (!request.payload || typeof request.payload !== "object" || Array.isArray(request.payload)) {
    throw new Error("Request payload must be a JSON object.");
  }
  if (!request.response_schema || typeof request.response_schema !== "object" || Array.isArray(request.response_schema)) {
    throw new Error("Request response_schema must be a JSON object.");
  }
  const expectedPayloadHash = requiredEnv("PAYLOAD_SHA256");
  if (!/^[a-f0-9]{64}$/i.test(expectedPayloadHash)) throw new Error("PAYLOAD_SHA256 is invalid.");
  if (broker.sha256(stableStringify(request.payload)) !== expectedPayloadHash.toLowerCase()) {
    throw new Error("Canonical request payload SHA256 mismatch.");
  }
  return { request, sourceRunId, sourceRunAttempt };
};

const downloadBrokerArtifact = (sourceRunId, artifactName, destination) => {
  if (!Number.isSafeInteger(Number(sourceRunId)) || Number(sourceRunId) < 1) {
    throw new Error("Artifact source run ID is invalid.");
  }
  resetDirectory(destination);
  try {
    runGh(["run", "download", String(sourceRunId), "--repo", requiredEnv("GITHUB_REPOSITORY"), "--name", artifactName, "--dir", destination]);
    return true;
  } catch (error) {
    resetDirectory(destination);
    if (error?.isArtifactNotFound) return false;
    throw new Error(\`Artifact download failed for \${artifactName}: not classified as artifact-missing, refusing to treat as missing.\`);
  }
};

const verifyResponseArtifact = async (artifactFile, request) => {
  const { broker } = await loadBrokerModules();
  let artifact;
  try {
    artifact = JSON.parse(readFileSync(artifactFile, "utf8"));
  } catch {
    throw new Error("Response artifact is missing or invalid JSON.");
  }
  if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
    throw new Error("Response artifact must be a JSON object.");
  }
  if (typeof artifact.response_text !== "string" || artifact.response_text.length === 0) {
    throw new Error("Response artifact has no response text.");
  }
  if (!/^[a-f0-9]{64}$/i.test(artifact.response_sha256 || "") || !/^[a-f0-9]{64}$/i.test(artifact.artifact_sha256 || "")) {
    throw new Error("Response artifact contains invalid SHA256 fields.");
  }
  const { artifact_sha256: suppliedArtifactHash, ...artifactBody } = artifact;
  if (broker.sha256(stableStringify(artifactBody)) !== suppliedArtifactHash) {
    throw new Error("Response artifact canonical SHA256 mismatch.");
  }
  if (broker.sha256(artifact.response_text) !== artifact.response_sha256) {
    throw new Error("Response text SHA256 mismatch.");
  }
  if (
    artifact.request_id !== request.request_id ||
    Number(artifact.root_run_id) !== Number(request.root_run_id) ||
    Number(artifact.execution_run_id) !== Number(request.execution_run_id) ||
    artifact.model !== request.model
  ) {
    throw new Error("Response artifact request identity mismatch.");
  }
  if (artifact.request_payload_sha256 !== broker.sha256(stableStringify(request.payload))) {
    throw new Error("Response artifact payload SHA256 mismatch.");
  }
  broker.validateGeminiResponse(
    { candidates: [{ finishReason: "STOP", content: { parts: [{ text: artifact.response_text }] } }] },
    request.response_schema
  );
  return artifact;
};

const markReservationIndeterminate = async (requestId, reason) => {
  const { broker } = await loadBrokerModules();
  const current = await ledgerGet(requestId);
  if (!current || current.status !== "RESERVED") {
    throw new Error("Cannot mark a non-RESERVED ledger record INDETERMINATE.");
  }
  const next = broker.createIndeterminateRecord(current, String(reason).slice(0, 500));
  await ledgerPut(requestId, next, current);
};

async function reserve() {
  const { broker } = await loadBrokerModules();
  await ensureLedgerBranch();
  const { request } = await readBrokerRequest();
  const id = request.request_id;
  const current = await ledgerGet(id);
  if (current === null) {
    const reservation = broker.createReservationRecord(request, {
      broker_run_id: positiveIntegerEnv("GITHUB_RUN_ID"),
      reserved_at: new Date().toISOString()
    });
    await ledgerPut(id, reservation, null);
    writeRuntimeOutput("mode", "new");
    return;
  }
  if (current.status === "INDETERMINATE") {
    throw new Error("Request is terminal INDETERMINATE; duplicate execution rejected.");
  }
  const deterministicArtifactName = responseArtifactName(request.execution_run_id, id);
  if (current.status === "RESERVED") {
    const downloaded = downloadBrokerArtifact(current.broker_run_id, deterministicArtifactName, RECOVERY_DIR);
    if (!downloaded) {
      await markReservationIndeterminate(id, "RESERVED recovery artifact missing or unavailable.");
      throw new Error("RESERVED recovery artifact is missing; request marked INDETERMINATE.");
    }
    let artifact;
    try {
      artifact = await verifyResponseArtifact(path.join(RECOVERY_DIR, "response.json"), request);
    } catch {
      await markReservationIndeterminate(id, "RESERVED recovery artifact failed verification.");
      throw new Error("RESERVED recovery artifact is invalid; request marked INDETERMINATE.");
    }
    const completed = broker.createCompletedRecord(current, {
      completed_at: new Date().toISOString(),
      response_artifact_name: deterministicArtifactName,
      response_sha256: artifact.response_sha256
    });
    await ledgerPut(id, completed, current);
    writeRuntimeOutput("mode", "reuse");
    return;
  }
  if (current.status === "COMPLETED") {
    if (typeof current.response_artifact_name !== "string" || current.response_artifact_name.length === 0) {
      throw new Error("COMPLETED ledger record has no response artifact name.");
    }
    const downloaded = downloadBrokerArtifact(current.broker_run_id, current.response_artifact_name, RECOVERY_DIR);
    if (!downloaded) throw new Error("COMPLETED response artifact is unavailable; regeneration rejected.");
    const artifact = await verifyResponseArtifact(path.join(RECOVERY_DIR, "response.json"), request);
    if (artifact.response_sha256 !== current.response_sha256) {
      throw new Error("COMPLETED response artifact hash does not match ledger.");
    }
    const decision = broker.classifyExistingReservation(current, {
      request,
      responseArtifactExists: true,
      responseArtifactSha256: artifact.response_sha256
    });
    if (decision.action !== "REUSE_RESPONSE") {
      throw new Error("Existing COMPLETED reservation was not approved for reuse.");
    }
    writeRuntimeOutput("mode", "reuse");
    return;
  }
  throw new Error("Unsupported ledger status; refusing to continue.");
}

async function invoke() {
  const { broker, fetchGeminiWithRetry } = await loadBrokerModules();
  const { request } = await readBrokerRequest();
  const id = request.request_id;
  const currentRunId = positiveIntegerEnv("GITHUB_RUN_ID");
  const reservation = await ledgerGet(id);
  if (!reservation || reservation.status !== "RESERVED") {
    throw new Error("Gemini invocation requires a RESERVED ledger record.");
  }
  if (Number(reservation.broker_run_id) !== currentRunId) {
    throw new Error("Reservation belongs to a different Broker Run.");
  }
  try {
    const apiKey = requiredEnv("GEMINI_API_KEY");
    const endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      \`\${encodeURIComponent(request.model)}:generateContent\`;
    const response = await fetchGeminiWithRetry(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(request.payload)
    });
    let responsePayload;
    try {
      responsePayload = await response.json();
    } catch {
      throw new Error("Gemini response body is invalid or could not be parsed.");
    }
    if (!response.ok) throw new Error(\`Gemini returned HTTP \${Number(response.status) || 0}.\`);
    broker.validateGeminiResponse(responsePayload, request.response_schema);
    const artifact = broker.createResponseArtifact(request, responsePayload, {
      created_at: new Date().toISOString()
    });
    if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
      throw new Error("Response artifact creation returned an invalid object.");
    }
    const { artifact_sha256: suppliedArtifactHash, ...artifactBody } = artifact;
    if (
      !/^[a-f0-9]{64}$/i.test(suppliedArtifactHash || "") ||
      broker.sha256(stableStringify(artifactBody)) !== suppliedArtifactHash
    ) {
      throw new Error("Created response artifact canonical SHA256 verification failed.");
    }
    if (
      typeof artifact.response_text !== "string" ||
      artifact.response_text.length === 0 ||
      broker.sha256(artifact.response_text) !== artifact.response_sha256
    ) {
      throw new Error("Created response text SHA256 verification failed.");
    }
    if (
      artifact.request_id !== request.request_id ||
      Number(artifact.root_run_id) !== Number(request.root_run_id) ||
      Number(artifact.execution_run_id) !== Number(request.execution_run_id) ||
      artifact.model !== request.model ||
      artifact.request_payload_sha256 !== broker.sha256(stableStringify(request.payload))
    ) {
      throw new Error("Created response artifact identity verification failed.");
    }
    resetDirectory(RESPONSE_DIR);
    writeFileSync(
      path.join(RESPONSE_DIR, "response.json"),
      \`\${JSON.stringify(artifact, null, 2)}\n\`,
      { encoding: "utf8", flag: "wx" }
    );
  } catch (error) {
    const reason = error instanceof Error
      ? error.message.slice(0, 500)
      : "Gemini invocation or response artifact creation failed.";
    try {
      await markReservationIndeterminate(id, reason);
    } catch {
      throw new Error("Gemini invocation failed and INDETERMINATE persistence could not be verified.");
    }
    throw new Error("Gemini invocation failed; reservation marked INDETERMINATE.");
  }
}

async function reuse() {
  const { broker } = await loadBrokerModules();
  const { request } = await readBrokerRequest();
  const id = request.request_id;
  const current = await ledgerGet(id);
  if (!current) throw new Error("Cannot reuse response: ledger record does not exist.");
  if (current.status !== "COMPLETED") {
    throw new Error("Response reuse requires a COMPLETED ledger record.");
  }
  const recoveryFile = path.join(RECOVERY_DIR, "response.json");
  let artifact;
  try {
    artifact = await verifyResponseArtifact(recoveryFile, request);
  } catch {
    throw new Error("Recovery response artifact failed verification; refusing reuse.");
  }
  if (artifact.response_sha256 !== current.response_sha256) {
    throw new Error("Recovery response hash does not match COMPLETED ledger.");
  }
  const decision = broker.classifyExistingReservation(current, {
    request,
    responseArtifactExists: true,
    responseArtifactSha256: artifact.response_sha256
  });
  if (!decision || decision.action !== "REUSE_RESPONSE") {
    throw new Error("Ledger classification rejected response reuse.");
  }
  const latest = await ledgerGet(id);
  if (
    !latest ||
    latest.status !== "COMPLETED" ||
    latest.response_sha256 !== artifact.response_sha256 ||
    latest.response_artifact_name !== current.response_artifact_name ||
    Number(latest.broker_run_id) !== Number(current.broker_run_id)
  ) {
    throw new Error("Ledger state changed during reuse; refusing to write output.");
  }
  resetDirectory(RESPONSE_DIR);
  writeFileSync(
    path.join(RESPONSE_DIR, "response.json"),
    \`\${JSON.stringify(artifact, null, 2)}\n\`,
    { encoding: "utf8", flag: "wx" }
  );
}

async function complete() {
  const { broker } = await loadBrokerModules();
  const { request } = await readBrokerRequest();
  const id = request.request_id;
  const currentRunId = positiveIntegerEnv("GITHUB_RUN_ID");
  const current = await ledgerGet(id);
  if (!current) throw new Error("Cannot complete request: ledger record does not exist.");
  if (current.status === "COMPLETED") {
    const existingDirectory = path.join(requiredEnv("RUNNER_TEMP"), "gemini-broker-completed-verification");
    const downloaded = downloadBrokerArtifact(
      current.broker_run_id,
      current.response_artifact_name,
      existingDirectory
    );
    if (!downloaded) {
      throw new Error("COMPLETED response artifact is unavailable; no regeneration allowed.");
    }
    const existingArtifact = await verifyResponseArtifact(
      path.join(existingDirectory, "response.json"),
      request
    );
    if (existingArtifact.response_sha256 !== current.response_sha256) {
      throw new Error("Existing COMPLETED artifact does not match ledger.");
    }
    const decision = broker.classifyExistingReservation(current, {
      request,
      responseArtifactExists: true,
      responseArtifactSha256: existingArtifact.response_sha256
    });
    if (!decision || decision.action !== "REUSE_RESPONSE") {
      throw new Error("Existing COMPLETED record failed verification.");
    }
    return;
  }
  if (current.status !== "RESERVED") {
    throw new Error("Completion requires a RESERVED ledger record.");
  }
  if (Number(current.broker_run_id) !== currentRunId) {
    throw new Error("Cannot complete a reservation owned by another Broker Run.");
  }
  const expectedArtifactName = responseArtifactName(request.execution_run_id, id);
  const verificationDirectory = path.join(requiredEnv("RUNNER_TEMP"), "gemini-broker-upload-verification");
  const downloaded = downloadBrokerArtifact(currentRunId, expectedArtifactName, verificationDirectory);
  if (!downloaded) {
    await markReservationIndeterminate(id, "Uploaded response artifact is missing or unavailable during completion.");
    throw new Error("Response artifact upload verification failed; reservation marked INDETERMINATE.");
  }
  let artifact;
  try {
    artifact = await verifyResponseArtifact(path.join(verificationDirectory, "response.json"), request);
  } catch {
    await markReservationIndeterminate(id, "Uploaded response artifact failed identity, hash or schema verification.");
    throw new Error("Uploaded response artifact is invalid; reservation marked INDETERMINATE.");
  }
  const latest = await ledgerGet(id);
  if (
    !latest ||
    latest.status !== "RESERVED" ||
    Number(latest.broker_run_id) !== currentRunId ||
    broker.sha256(stableStringify(latest)) !== broker.sha256(stableStringify(current))
  ) {
    throw new Error("Ledger reservation changed during completion; refusing state transition.");
  }
  const completedRecord = broker.createCompletedRecord(latest, {
    completed_at: new Date().toISOString(),
    response_artifact_name: expectedArtifactName,
    response_sha256: artifact.response_sha256
  });
  await ledgerPut(id, completedRecord, latest);
  const persisted = await ledgerGet(id);
  if (
    !persisted ||
    persisted.status !== "COMPLETED" ||
    persisted.response_artifact_name !== expectedArtifactName ||
    persisted.response_sha256 !== artifact.response_sha256 ||
    Number(persisted.broker_run_id) !== currentRunId
  ) {
    throw new Error("COMPLETED ledger persistence could not be verified.");
  }
}

export async function runBroker(action = process.argv[2]) {
  const actions = { reserve, invoke, reuse, complete };
  if (typeof action !== "string" || !Object.hasOwn(actions, action)) {
    throw new Error("Expected runtime action: reserve, invoke, reuse, or complete.");
  }
  await actions[action]();
}

async function main() {
  await runBroker();
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : "Runtime operation failed.";
    process.stderr.write(\`Gemini Broker Runtime: \${message}\n\`);
    process.exitCode = 1;
  });
}
