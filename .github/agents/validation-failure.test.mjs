import test from "node:test";
import assert from "node:assert/strict";
import {
  createValidationFailureReport,
  validateValidationFailureReport,
} from "./validation-failure.mjs";

const expected = {
  baseSha: "f76746a07566ebdc3b03179ad7a2b872544ba826",
  patchSha256: "a".repeat(64),
  runId: "47993524953",
  runAttempt: 1,
  allowedFiles: [".github/agents/run-agents.mjs", ".github/agents/agent-pipeline.test.mjs"],
};

function makeReport(overrides = {}) {
  return createValidationFailureReport({
    log: "bun run test failed with exit code 1",
    exitCode: 1,
    ...expected,
    createdAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  });
}

test("creates and verifies a structured validation failure artifact", () => {
  const report = makeReport();
  assert.equal(report.schema_version, 1);
  assert.equal(report.failure_stage, "build_typecheck_lint_test");
  assert.equal(report.exit_code, 1);
  assert.equal(validateValidationFailureReport(report, expected), true);
});

test("records the exact failed command and failing test label", () => {
  const report = makeReport({
    command: "node --test .github/agents/*.test.mjs",
    log: "test output\\nnot ok 1 - rejects stale validation artifacts\\nAssertionError: expected SHA mismatch",
  });
  assert.equal(report.command, "node --test .github/agents/*.test.mjs");
  assert.equal(report.failed_test, "rejects stale validation artifacts");
  assert.match(report.error_message, /rejects stale validation artifacts/);
});

test("rejects malformed and unsupported artifact structures", () => {
  assert.throws(() => validateValidationFailureReport(null, expected), /must be an object/);
  assert.throws(() => validateValidationFailureReport({ ...makeReport(), schema_version: 2 }, expected), /Unsupported/);
  assert.throws(() => validateValidationFailureReport({ ...makeReport(), log_excerpt: "" }, expected), /log excerpt/);
});

test("rejects a mismatched base SHA or patch SHA", () => {
  const report = makeReport();
  assert.throws(() => validateValidationFailureReport(report, { ...expected, baseSha: "b".repeat(40) }), /base SHA/);
  assert.throws(() => validateValidationFailureReport(report, { ...expected, patchSha256: "b".repeat(64) }), /patch SHA/);
});

test("rejects a mismatched workflow run ID or attempt", () => {
  const report = makeReport();
  assert.throws(() => validateValidationFailureReport(report, { ...expected, runId: "47993524954" }), /run ID/);
  assert.throws(() => validateValidationFailureReport(report, { ...expected, runAttempt: 2 }), /run attempt/);
});

test("rejects changed, duplicate, unsafe and workflow paths in the repair allowlist", () => {
  const report = makeReport();
  assert.throws(() => validateValidationFailureReport(report, {
    ...expected,
    allowedFiles: [".github/agents/run-agents.mjs"],
  }), /file set/);
  assert.throws(() => createValidationFailureReport({
    log: "failed", exitCode: 1, ...expected,
    allowedFiles: [".github/workflows/ai-agent-team.yml"],
  }), /Disallowed generated file path/);
  assert.throws(() => createValidationFailureReport({
    log: "failed", exitCode: 1, ...expected,
    allowedFiles: ["../outside.mjs"],
  }), /Disallowed generated file path/);
  assert.throws(() => createValidationFailureReport({
    log: "failed", exitCode: 1, ...expected,
    allowedFiles: [".github/agents/run-agents.mjs", ".github/agents/run-agents.mjs"],
  }), /duplicates/);
});

test("redacts secret environment values and bounds the retained log excerpt", () => {
  const secret = "sensitive-token-value-123";
  const report = createValidationFailureReport({
    log: "prefix ".repeat(4000) + "token=" + secret + " api_key=credential-shape-value",
    exitCode: 1,
    ...expected,
    env: { TEST_API_TOKEN: secret },
  });
  assert.equal(report.log_excerpt.includes(secret), false);
  assert.equal(report.log_excerpt.includes("credential-shape-value"), false);
  assert.ok(report.log_excerpt.length <= 12000);
  assert.ok(report.log_excerpt.includes("[REDACTED]"));
});
