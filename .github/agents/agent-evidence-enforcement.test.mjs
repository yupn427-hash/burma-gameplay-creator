import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateAcceptanceEvidence,
  validateDeveloperEvidence,
} from "./agent-evidence-enforcement.mjs";

const plan = {
  task_issue_number: 42,
  files_to_change: ["src/feature.ts", "src/feature.test.ts"],
  review_files: ["src/feature.ts", "src/feature.test.ts", "src/shared.ts"],
  acceptance_criteria: ["Feature returns the expected value", "Shared helper handles empty input"],
};
const original = {
  "src/feature.ts": "export function feature() { return helper(); }",
  "src/feature.test.ts": 'test("Feature returns the expected value", () => { assert.equal(feature(), 1); });\ntest("Shared helper handles empty input", () => { assert.equal(helper(""), ""); });',
  "src/shared.ts": "export function helper(value = 1) { return value; }",
};
const evidence = {
  schema_version: 1,
  base_sha: "a".repeat(40),
  file_audits: [
    {
      path: "src/feature.ts",
      disposition: "changed",
      rationale: "Implementation was updated to satisfy the feature behavior.",
      source_quote: "export function feature() { return helper(); }",
      criterion_checks: [{
        criterion: "Feature returns the expected value",
        test_path: "src/feature.test.ts",
        test_name: "Feature returns the expected value",
        test_quote: 'test("Feature returns the expected value", () => { assert.equal(feature(), 1); });',
      }],
    },
    {
      path: "src/feature.test.ts",
      disposition: "changed",
      rationale: "The regression assertion is part of the requested implementation.",
      source_quote: 'test("Feature returns the expected value"',
      criterion_checks: [],
    },
    {
      path: "src/shared.ts",
      disposition: "unchanged",
      rationale: "The helper already satisfies the criterion; no modification is required.",
      source_quote: "export function helper(value = 1) { return value; }",
      criterion_checks: [{
        criterion: "Shared helper handles empty input",
        test_path: "src/feature.test.ts",
        test_name: "Shared helper handles empty input",
        test_quote: 'test("Shared helper handles empty input", () => { assert.equal(helper(""), ""); });',
      }],
    },
  ],
};

test("validates every review file and exact original-source evidence", () => {
  const result = validateDeveloperEvidence({
    plan,
    evidence,
    changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
  });
  assert.deepEqual(result.reviewed_files, plan.review_files);
  assert.equal(result.criterion_test_mappings.length, 2);
});

test("rejects a silently skipped review file", () => {
  assert.throws(() => validateDeveloperEvidence({
    plan,
    evidence: { ...evidence, file_audits: evidence.file_audits.slice(0, 2) },
    changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
  }), /one file audit for every/);
});

test("rejects missing criterion coverage and incorrect change disposition", () => {
  const missing = structuredClone(evidence);
  missing.file_audits[2].criterion_checks = [];
  assert.throws(() => validateDeveloperEvidence({
    plan, evidence: missing, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
  }), /does not map every acceptance criterion/);

  const wrongDisposition = structuredClone(evidence);
  wrongDisposition.file_audits[0].disposition = "unchanged";
  assert.throws(() => validateDeveloperEvidence({
    plan, evidence: wrongDisposition, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
  }), /does not match the actual patch/);
});

test("passes only when every mapped test is present and appears in the successful verbose log", () => {
  const result = evaluateAcceptanceEvidence({
    plan,
    evidence,
    testStatus: 0,
    testLog: "✓ Feature returns the expected value\n✓ Shared helper handles empty input",
    readFile: (file) => original[file],
  });
  assert.equal(result.passed, true);
  assert.equal(result.verifiedCount, 2);
});

test("blocks missing test evidence, absent test output, and failing test runs", () => {
  const missingLog = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 0,
    testLog: "✓ Feature returns the expected value",
    readFile: (file) => original[file],
  });
  assert.equal(missingLog.passed, false);
  assert.equal(missingLog.verifiedCount, 1);

  const failed = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 1,
    testLog: "✓ Feature returns the expected value\n✓ Shared helper handles empty input",
    readFile: (file) => original[file],
  });
  assert.equal(failed.passed, false);
  assert.equal(failed.verifiedCount, 0);
});
