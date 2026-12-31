import { pathToFileURL } from "node:url";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { isAllowedGeneratedFile } from "./generated-file-policy.mjs";
import { scanSourceFiles } from "./agent-security-scan.mjs";

const MARKER = /^<!-- agent-task-noop-v1:([A-Za-z0-9+/]+={0,2}) -->(?:\r?\n|$)/;
const MAX_BYTES = 40_000;
const TEST_KEYS = ["build", "typecheck", "lint", "app_tests", "agent_tests", "security_scan"];
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0;
function exactKeys(value, keys) {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort(), expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

export function validateNoOpEvidence(value, { requireValidation = false } = {}) {
  const baseKeys = ["schema_version", "outcome", "task_id", "issue_number", "task_attempt", "base_sha", "run_id", "run_attempt", "acceptance_criteria", "no_change_evidence"];
  const keys = value?.schema_version === 2
    ? [...baseKeys, "runtime_evidence", "security_scan", "reviewers", "review_gate", "validation"]
    : [...baseKeys, "security_scan", "reviewers", "review_gate", "validation"];
  if (!exactKeys(value, keys) || ![1, 2].includes(value.schema_version) || value.outcome !== "no_changes") throw new Error("No-op evidence has an invalid schema or outcome.");
  if (value.task_id !== null && (typeof value.task_id !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(value.task_id))) throw new Error("No-op evidence task_id is invalid.");
  if (value.issue_number !== null && (!Number.isSafeInteger(value.issue_number) || value.issue_number < 1)) throw new Error("No-op evidence issue_number is invalid.");
  if (value.task_id !== null && value.issue_number === null) throw new Error("Queue no-op evidence requires its originating issue number.");
  for (const field of ["task_attempt", "run_id", "run_attempt"]) if (!Number.isSafeInteger(value[field]) || value[field] < 1) throw new Error("No-op evidence " + field + " is invalid.");
  if (typeof value.base_sha !== "string" || !/^[a-f0-9]{40}$/i.test(value.base_sha)) throw new Error("No-op evidence base_sha must be a full Git commit SHA.");
  if (!Array.isArray(value.acceptance_criteria) || value.acceptance_criteria.length < 1 || value.acceptance_criteria.length > 12 || !value.acceptance_criteria.every(nonEmpty)) throw new Error("No-op evidence must contain 1-12 acceptance criteria.");
  if (!Array.isArray(value.no_change_evidence) || value.no_change_evidence.length !== value.acceptance_criteria.length) throw new Error("No-op evidence must map every acceptance criterion exactly once.");
  const criteria = new Set();
  for (const item of value.no_change_evidence) {
    if (!exactKeys(item, ["criterion", "rationale", "files"]) || !nonEmpty(item.criterion) || !nonEmpty(item.rationale) || !Array.isArray(item.files) || item.files.length < 1 || item.files.length > 5) throw new Error("No-op criterion evidence is malformed.");
    if (criteria.has(item.criterion)) throw new Error("No-op criterion evidence contains duplicates.");
    criteria.add(item.criterion);
    if (!value.acceptance_criteria.includes(item.criterion)) throw new Error("No-op evidence references a criterion outside the accepted plan.");
    const paths = new Set();
    for (const file of item.files) {
      if (!exactKeys(file, ["path", "sha256"]) || !nonEmpty(file.path) || !/^[a-f0-9]{64}$/i.test(file.sha256) || paths.has(file.path)) throw new Error("No-op evidence file hash entry is invalid.");
      paths.add(file.path);
    }
  }
  if (criteria.size !== value.acceptance_criteria.length || value.acceptance_criteria.some((criterion) => !criteria.has(criterion))) throw new Error("No-op evidence does not cover every acceptance criterion.");
  if (value.schema_version === 2) {
    const runtime = value.runtime_evidence;
    const runtimeKeys = ["schema_version", "task_mode", "task_id", "issue_number", "queue_snapshot_present", "task_context_resolved", "event_name", "workflow_name", "agent_responses"];
    if (!exactKeys(runtime, runtimeKeys) || runtime.schema_version !== 1 ||
        !["manual", "queue", "app_issue", "direct_issue"].includes(runtime.task_mode) ||
        runtime.task_id !== value.task_id || runtime.issue_number !== value.issue_number ||
        typeof runtime.queue_snapshot_present !== "boolean" || runtime.task_context_resolved !== true ||
        !(runtime.event_name === null || nonEmpty(runtime.event_name)) ||
        !(runtime.workflow_name === null || nonEmpty(runtime.workflow_name)) ||
        !Array.isArray(runtime.agent_responses) || runtime.agent_responses.length < 1 || runtime.agent_responses.length > 12) {
      throw new Error("No-op runtime evidence is malformed or does not match the task identity.");
    }
    if (runtime.task_mode === "queue" && runtime.task_id !== null && !runtime.queue_snapshot_present) {
      throw new Error("Queue-mode runtime evidence must confirm a supplied Queue Snapshot.");
    }
    if (runtime.task_mode === "app_issue" &&
        (!Number.isSafeInteger(runtime.issue_number) || runtime.issue_number < 1 ||
         runtime.task_id !== "app-issue-" + runtime.issue_number || runtime.queue_snapshot_present ||
         runtime.event_name !== "issues")) {
      throw new Error("App Issue runtime evidence does not match the validated Issue context.");
    }
    if (runtime.task_mode === "direct_issue" &&
        (!Number.isSafeInteger(runtime.issue_number) || runtime.issue_number < 1 ||
         runtime.task_id !== "dispatcher-issue-" + runtime.issue_number || runtime.queue_snapshot_present)) {
      throw new Error("Direct Issue runtime evidence does not match the validated Issue context.");
    }
    for (const response of runtime.agent_responses) {
      if (!exactKeys(response, ["agent", "provider", "http_status", "finish_reason", "response_chars"]) ||
          !nonEmpty(response.agent) || !nonEmpty(response.provider) ||
          !Number.isSafeInteger(response.http_status) || response.http_status < 200 || response.http_status > 299 ||
          !nonEmpty(response.finish_reason) || !Number.isSafeInteger(response.response_chars) || response.response_chars < 1) {
        throw new Error("No-op runtime evidence contains an invalid Agent response record.");
      }
    }
  }
  if (!exactKeys(value.security_scan, ["schema_version", "gate", "findings"]) || value.security_scan.schema_version !== 1 || value.security_scan.gate !== "PASS" || !Array.isArray(value.security_scan.findings) || value.security_scan.findings.some((finding) => finding?.severity === "critical" || finding?.severity === "high")) throw new Error("No-op evidence is missing a passing deterministic security scan.");
  if (!isRecord(value.reviewers) || !isRecord(value.reviewers.qa) || !isRecord(value.reviewers.security) || value.reviewers.qa.approved !== true || !Array.isArray(value.reviewers.qa.untested_criteria) || value.reviewers.qa.untested_criteria.length !== 0 || value.reviewers.security.approved !== true || value.reviewers.security.gate !== "PASS") throw new Error("No-op evidence requires independent QA and Security approval.");
  if (!isRecord(value.review_gate) || value.review_gate.passed !== true || !Array.isArray(value.review_gate.blockers) || value.review_gate.blockers.length !== 0) throw new Error("No-op evidence review gate did not pass.");
  if (!requireValidation) {
    if (value.validation !== null) throw new Error("Generated no-op evidence must not claim validation has already run.");
    return value;
  }
  if (!exactKeys(value.validation, ["job_name", "conclusion", "tests"]) || value.validation.job_name !== "Validate no-op completion (secret-isolated)" || value.validation.conclusion !== "success" || !exactKeys(value.validation.tests, TEST_KEYS) || TEST_KEYS.some((key) => value.validation.tests[key] !== "success")) throw new Error("No-op evidence is missing successful deterministic validation results.");
  return value;
}


export async function verifyNoOpEvidenceFiles(evidence, { root = process.cwd(), requireValidation = false } = {}) {
  validateNoOpEvidence(evidence, { requireValidation });
  const rootPath = await fs.realpath(root);
  const paths = [...new Set(evidence.no_change_evidence.flatMap((item) => item.files.map((file) => file.path)))];
  if (paths.length < 1 || paths.length > 5) throw new Error("No-op evidence must reference 1-5 unique existing source files.");
  const existingFiles = [];
  const hashes = new Map();
  for (const filePath of paths) {
    if (!isAllowedGeneratedFile(filePath)) throw new Error("No-op evidence references a disallowed repository path: " + filePath);
    const absolutePath = path.resolve(rootPath, filePath);
    if (!absolutePath.startsWith(rootPath + path.sep)) throw new Error("No-op evidence path escapes the repository root: " + filePath);
    const realPath = await fs.realpath(absolutePath);
    if (!realPath.startsWith(rootPath + path.sep)) throw new Error("No-op evidence symlink escapes the repository root: " + filePath);
    const stat = await fs.stat(realPath);
    if (!stat.isFile()) throw new Error("No-op evidence path is not a regular file: " + filePath);
    const content = await fs.readFile(realPath, "utf8");
    if (Buffer.byteLength(content, "utf8") > 70_000) throw new Error("No-op evidence source file exceeds 70 KB: " + filePath);
    const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
    hashes.set(filePath, sha256);
    existingFiles.push({ path: filePath, content });
  }
  for (const item of evidence.no_change_evidence) {
    for (const file of item.files) {
      if (hashes.get(file.path) !== file.sha256) throw new Error("No-op evidence source hash does not match the checked-out base commit: " + file.path);
    }
  }
  const securityScan = scanSourceFiles(existingFiles);
  if (securityScan.gate !== "PASS") throw new Error("Deterministic security scan blocked no-op source evidence.");
  if (JSON.stringify(securityScan) !== JSON.stringify(evidence.security_scan)) throw new Error("No-op security scan evidence does not match the re-scanned source files.");
  return { files: existingFiles, securityScan };
}

export function parseNoOpEvidenceComment(comment) {
  if (typeof comment?.body !== "string" || !comment.body) return { success: false, error: "No-op evidence comment body is missing." };
  if ((comment.body.match(/<!-- agent-task-noop-v1:/g) || []).length !== 1) return { success: false, error: "No-op evidence comment must contain exactly one marker." };
  const match = MARKER.exec(comment.body);
  if (!match) return { success: false, error: "No-op evidence marker must be at the start of the comment." };
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length > MAX_BYTES || bytes.toString("base64") !== match[1]) return { success: false, error: "No-op evidence base64 is non-canonical or exceeds 40 KB." };
  let decoded;
  try { decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return { success: false, error: "No-op evidence is not valid UTF-8." }; }
  let evidence;
  try { evidence = JSON.parse(decoded); } catch { return { success: false, error: "No-op evidence is not valid JSON." }; }
  try { validateNoOpEvidence(evidence, { requireValidation: true }); } catch (error) { return { success: false, error: String(error?.message || error) }; }
  return { success: true, evidence };
}

async function main() {
  const [command, file] = process.argv.slice(2);
  if (!["verify-generated", "verify-completed"].includes(command) || !file) {
    throw new Error("Usage: node no-op-evidence.mjs <verify-generated|verify-completed> <evidence-file>");
  }
  const raw = await fs.readFile(file, "utf8");
  if (Buffer.byteLength(raw, "utf8") > MAX_BYTES) throw new Error("No-op evidence exceeds the 40 KB limit.");
  const evidence = JSON.parse(raw);
  const requireValidation = command === "verify-completed";
  validateNoOpEvidence(evidence, { requireValidation });
  const checkedOutSha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (checkedOutSha !== evidence.base_sha) throw new Error("Checked-out Git commit does not match no-op evidence base_sha.");
  await verifyNoOpEvidenceFiles(evidence, { requireValidation });
  const expected = {
    base_sha: process.env.BASE_SHA,
    run_id: Number(process.env.RUN_ID),
    run_attempt: Number(process.env.RUN_ATTEMPT),
    task_id: process.env.TASK_ID || null,
    issue_number: process.env.ISSUE_NUMBER ? Number(process.env.ISSUE_NUMBER) : null,
    task_attempt: Number(process.env.TASK_ATTEMPT || 1),
  };
  for (const [key, expectedValue] of Object.entries(expected)) if (evidence[key] !== expectedValue) throw new Error("Generated no-op evidence " + key + " does not match this workflow run.");
  console.log("Generated no-op evidence is valid and bound to this exact workflow attempt and base commit.");
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
