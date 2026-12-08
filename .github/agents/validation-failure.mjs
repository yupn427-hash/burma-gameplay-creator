import fs from "node:fs/promises";
import path from "node:path";
import { isAllowedGeneratedFile } from "./generated-file-policy.mjs";

const MAX_LOG_CHARS = 12000;
const SHA40 = /^[a-f0-9]{40}$/i;
const SHA64 = /^[a-f0-9]{64}$/i;
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizeAllowedFiles(files) {
  assert(Array.isArray(files) && files.length >= 1 && files.length <= 5,
    "allowed_files must contain 1-5 paths.");
  const normalized = [...new Set(files)];
  assert(normalized.length === files.length, "allowed_files must not contain duplicates.");
  for (const file of normalized) {
    assert(typeof file === "string" && isAllowedGeneratedFile(file),
      "Disallowed generated file path: " + String(file));
    assert(!file.startsWith(".github/workflows/"), "Workflow files cannot be repaired by Debugger.");
  }
  return normalized.sort();
}

function redactLog(log, env = process.env) {
  let value = String(log ?? "");
  for (const [name, secret] of Object.entries(env)) {
    if (!/(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(name)) continue;
    if (typeof secret !== "string" || secret.length < 6) continue;
    value = value.replaceAll(secret, "[REDACTED]");
  }
  value = value
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]{12,}/gi, "$1[REDACTED]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]");
  value = value.replace(/(api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|authorization)(\s*[:=]\s*)[^\s]+/gi, "$1$2[REDACTED]");
  return value.slice(-MAX_LOG_CHARS);
}

export function createValidationFailureReport({
  log,
  command = "build, type-check, lint and test",
  exitCode,
  baseSha,
  patchSha256,
  runId,
  runAttempt,
  allowedFiles,
  env = process.env,
  createdAt = new Date().toISOString(),
}) {
  assert(typeof log === "string" && log.trim().length > 0, "Validation log is required.");
  assert(Number.isInteger(exitCode) && exitCode !== 0, "A non-zero validation exit code is required.");
  assert(SHA40.test(String(baseSha)), "base_sha must be a 40-character commit SHA.");
  assert(SHA64.test(String(patchSha256)), "patch_sha256 must be a 64-character SHA-256.");
  assert(POSITIVE_INTEGER.test(String(runId)), "run_id must be a positive integer string.");
  assert(Number.isSafeInteger(runAttempt) && runAttempt >= 1, "run_attempt must be a positive integer.");
  const files = normalizeAllowedFiles(allowedFiles);
  const timestamp = new Date(createdAt);
  assert(Number.isFinite(timestamp.getTime()), "created_at must be a valid timestamp.");
  assert(typeof command === "string" && command.trim().length > 0 && command.length <= 300,
    "command must be a non-empty label of at most 300 characters.");
  const safeLog = redactLog(log, env);
  const lines = safeLog.split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean);
  const failedTestLine = [...lines].reverse().find((line) =>
    /^(?:not ok \\d+ - |✗\\s*|FAIL(?:ED)?\\s+)/i.test(line),
  );
  const failedTest = failedTestLine
    ? failedTestLine.replace(/^(?:not ok \\d+ - |✗\\s*|FAIL(?:ED)?\\s+)/i, "").slice(0, 300)
    : null;
  const errorMessage = (failedTestLine || lines.at(-1) || "Validation command failed.").slice(-1000);
  return {
    schema_version: 1,
    failure_stage: "build_typecheck_lint_test",
    failure_type: "validation_command_failed",
    command: command.trim(),
    failed_test: failedTest,
    error_message: errorMessage,
    exit_code: exitCode,
    log_excerpt: safeLog,
    base_sha: String(baseSha).toLowerCase(),
    patch_sha256: String(patchSha256).toLowerCase(),
    run_id: String(runId),
    run_attempt: runAttempt,
    allowed_files: files,
    created_at: timestamp.toISOString(),
  };
}

export function validateValidationFailureReport(report, expected) {
  assert(report && typeof report === "object" && !Array.isArray(report),
    "Validation failure artifact must be an object.");
  assert(report.schema_version === 1, "Unsupported validation failure schema.");
  assert(report.failure_stage === "build_typecheck_lint_test", "Unexpected failure stage.");
  assert(report.failure_type === "validation_command_failed", "Unexpected failure type.");
  assert(typeof report.command === "string" && report.command.length > 0 && report.command.length <= 300, "Failure command is missing.");
  assert(report.failed_test === null || (typeof report.failed_test === "string" && report.failed_test.length <= 300),
    "Failure test label is invalid.");
  assert(typeof report.error_message === "string" && report.error_message.length > 0 && report.error_message.length <= 1000,
    "Failure error message is invalid.");
  assert(Number.isInteger(report.exit_code) && report.exit_code !== 0, "Failure exit code is invalid.");
  assert(typeof report.log_excerpt === "string" && report.log_excerpt.length > 0
    && report.log_excerpt.length <= MAX_LOG_CHARS, "Failure log excerpt is invalid.");
  assert(SHA40.test(String(report.base_sha || "")), "Artifact base_sha is invalid.");
  assert(SHA64.test(String(report.patch_sha256 || "")), "Artifact patch_sha256 is invalid.");
  assert(POSITIVE_INTEGER.test(String(report.run_id || "")), "Artifact run_id is invalid.");
  assert(Number.isSafeInteger(report.run_attempt) && report.run_attempt >= 1, "Artifact run_attempt is invalid.");
  assert(Number.isFinite(new Date(report.created_at).getTime()), "Artifact created_at is invalid.");
  const files = normalizeAllowedFiles(report.allowed_files);
  assert(JSON.stringify(files) === JSON.stringify(report.allowed_files),
    "Artifact allowed_files must be sorted and unique.");
  assert(report.base_sha.toLowerCase() === String(expected.baseSha).toLowerCase(),
    "Validation artifact base SHA does not match this workflow run.");
  assert(report.patch_sha256.toLowerCase() === String(expected.patchSha256).toLowerCase(),
    "Validation artifact patch SHA does not match the generated patch.");
  assert(report.run_id === String(expected.runId),
    "Validation artifact run ID does not match this workflow run.");
  assert(report.run_attempt === Number(expected.runAttempt),
    "Validation artifact run attempt does not match this workflow attempt.");
  const expectedFiles = normalizeAllowedFiles(expected.allowedFiles);
  assert(JSON.stringify(files) === JSON.stringify(expectedFiles),
    "Validation artifact allowed file set does not match the generated patch.");
  return true;
}

function parseArguments(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--") || index + 1 >= argv.length) {
      throw new Error("Invalid command-line argument: " + key);
    }
    values[key.slice(2)] = argv[index + 1];
    index += 1;
  }
  return values;
}

async function runCli(argv) {
  const [command, ...rest] = argv;
  const args = parseArguments(rest);
  if (command === "create") {
    const log = await fs.readFile(args.log, "utf8");
    const allowedFiles = JSON.parse(await fs.readFile(args["allowed-files"], "utf8"));
    const report = createValidationFailureReport({
      log,
      command: args.command || "build, type-check, lint and test",
      exitCode: Number(args["exit-code"]),
      baseSha: args["base-sha"],
      patchSha256: args["patch-sha"],
      runId: args["run-id"],
      runAttempt: Number(args["run-attempt"]),
      allowedFiles,
    });
    await fs.mkdir(path.dirname(args.output), { recursive: true });
    await fs.writeFile(args.output, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    return;
  }
  if (command === "verify") {
    const report = JSON.parse(await fs.readFile(args.input, "utf8"));
    const allowedFiles = JSON.parse(await fs.readFile(args["allowed-files"], "utf8"));
    validateValidationFailureReport(report, {
      baseSha: args["base-sha"],
      patchSha256: args["patch-sha"],
      runId: args["run-id"],
      runAttempt: Number(args["run-attempt"]),
      allowedFiles,
    });
    process.stdout.write("Validation failure artifact identity and scope verified.\n");
    return;
  }
  throw new Error("Expected command: create or verify.");
}

if (process.argv[1] && import.meta.url === new URL("file://" + path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch((error) => {
    process.stderr.write(String(error?.message || error) + "\n");
    process.exitCode = 1;
  });
}
