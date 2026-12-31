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
    readCandidateFile: (file) => original[file],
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
    readCandidateFile: (file) => original[file],
  }), /one file audit for every/);
});

test("rejects missing criterion coverage and incorrect change disposition", () => {
  const missing = structuredClone(evidence);
  missing.file_audits[2].criterion_checks = [];
  assert.throws(() => validateDeveloperEvidence({
    plan, evidence: missing, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
    readCandidateFile: (file) => original[file],
  }), /does not map every acceptance criterion/);

  const wrongDisposition = structuredClone(evidence);
  wrongDisposition.file_audits[0].disposition = "unchanged";
  assert.throws(() => validateDeveloperEvidence({
    plan, evidence: wrongDisposition, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
    readCandidateFile: (file) => original[file],
  }), /does not match the actual patch/);
});



function vitestResults(status) {
  return {
    vitest: {
      testResults: [{
        name: "/workspace/src/feature.test.ts",
        assertionResults: [
          { title: "Feature returns the expected value", status: status.feature },
          { title: "Shared helper handles empty input", status: status.shared },
        ],
      }],
    },
    node: {},
  };
}

test("passes only when each exact mapped Vitest test has passed status", () => {
  const result = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 0,
    testLog: "Vitest completed",
    testResults: vitestResults({ feature: "passed", shared: "passed" }),
    readFile: (file) => original[file],
  });
  assert.equal(result.passed, true);
  assert.equal(result.verifiedCount, 2);
});

test("rejects skipped, pending, failed, missing and ambiguous mapped Vitest tests", () => {
  for (const status of ["skipped", "pending", "failed", undefined]) {
    const result = evaluateAcceptanceEvidence({
      plan, evidence, testStatus: 0, testLog: "Vitest completed",
      testResults: vitestResults({ feature: status, shared: "passed" }),
      readFile: (file) => original[file],
    });
    assert.equal(result.passed, false, "must reject status " + String(status));
    assert.equal(result.verifiedCount, 1);
  }

  const missing = vitestResults({ feature: "passed", shared: "passed" });
  missing.vitest.testResults[0].assertionResults.pop();
  const result = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 0, testLog: "Vitest completed",
    testResults: missing, readFile: (file) => original[file],
  });
  assert.equal(result.passed, false);
  assert.equal(result.items[1].test_status, "ambiguous");
});

test("uses exact file and test title for Node test-runner evidence", () => {
  const nodeEvidence = {
    vitest: { testResults: [] },
    node: {
      ".github/agents/example.test.mjs": {
        tests: [{
          name: "Feature returns the expected value",
          type: "test",
          status: "passed",
          children: [],
        }],
      },
    },
  };
  const nodePlan = {
    ...plan,
    files_to_change: plan.files_to_change,
    review_files: [...plan.review_files, ".github/agents/example.test.mjs"],
  };
  const nodeEvidenceDoc = structuredClone(evidence);
  nodeEvidenceDoc.file_audits[0].criterion_checks[0].test_path = ".github/agents/example.test.mjs";
  nodeEvidenceDoc.file_audits.push({
    path: ".github/agents/example.test.mjs",
    disposition: "unchanged",
    rationale: "The mapped Node test file is reviewed without modification.",
    source_quote: 'test("Feature returns the expected value")',
    criterion_checks: [],
  });
  const nodeTestSource = 'test("Feature returns the expected value", () => { assert.equal(feature(), 1); });';
  nodeEvidenceDoc.file_audits[0].criterion_checks[0].test_quote = nodeTestSource;
  const result = evaluateAcceptanceEvidence({
    plan: nodePlan, evidence: nodeEvidenceDoc, testStatus: 0,
    testLog: "Node tests completed", testResults: nodeEvidence,
    readFile: (file) => file === ".github/agents/example.test.mjs"
      ? nodeTestSource
      : original[file],
  });
  assert.equal(result.items[0].status, "passed");
  assert.equal(result.items[1].status, "not_verified");
});

test("blocks when structured test results are absent or the overall test process fails", () => {
  const absent = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 0, testLog: "✓ Feature returns the expected value",
    readFile: (file) => original[file],
  });
  assert.equal(absent.passed, false);
  assert.equal(absent.verifiedCount, 0);

  const failed = evaluateAcceptanceEvidence({
    plan, evidence, testStatus: 1, testLog: "Vitest failed",
    testResults: vitestResults({ feature: "passed", shared: "passed" }),
    readFile: (file) => original[file],
  });
  assert.equal(failed.passed, false);
  assert.equal(failed.verifiedCount, 0);

  for (const invalidStatus of [null, "", undefined, "not-a-number"]) {
    const invalid = evaluateAcceptanceEvidence({
      plan, evidence, testStatus: invalidStatus, testLog: "Vitest completed",
      testResults: vitestResults({ feature: "passed", shared: "passed" }),
      readFile: (file) => original[file],
    });
    assert.equal(invalid.passed, false, "must reject invalid exit status " + String(invalidStatus));
  }
});

test("rejects mapped no-op test callbacks even when structured runner status says passed", () => {
  const noOpSource = original["src/feature.test.ts"].replace("() => { assert.equal(feature(), 1); }", "() => {}");
  const noOpEvidence = structuredClone(evidence);
  noOpEvidence.file_audits[0].criterion_checks[0].test_quote = 'test("Feature returns the expected value", () => {})';
  assert.throws(() => validateDeveloperEvidence({
    plan, evidence: noOpEvidence, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
    readCandidateFile: (file) => file === "src/feature.test.ts" ? noOpSource : original[file],
  }), /executable inline assert\/expect assertion/);
  const evaluated = evaluateAcceptanceEvidence({
    plan, evidence: noOpEvidence, testStatus: 0, testLog: "Vitest completed",
    testResults: vitestResults({ feature: "passed", shared: "passed" }),
    readFile: (file) => file === "src/feature.test.ts" ? noOpSource : original[file],
  });
  assert.equal(evaluated.passed, false);
  assert.equal(evaluated.items[0].assertion_verified, false);
});

test("validates test quotes against patched candidate source while retaining original audit quotes", () => {
  const candidateTest = original["src/feature.test.ts"].replace("assert.equal(feature(), 1)", "assert.equal(feature(), 2)");
  const candidateEvidence = structuredClone(evidence);
  candidateEvidence.file_audits[0].criterion_checks[0].test_quote = 'test("Feature returns the expected value", () => { assert.equal(feature(), 2); });';
  const result = validateDeveloperEvidence({
    plan, evidence: candidateEvidence, changedFiles: ["src/feature.ts", "src/feature.test.ts"],
    readOriginalFile: (file) => original[file],
    readCandidateFile: (file) => file === "src/feature.test.ts" ? candidateTest : original[file],
  });
  assert.equal(result.criterion_test_mappings[0].test_quote, candidateEvidence.file_audits[0].criterion_checks[0].test_quote);
});

test("recognizes direct Vitest expect assertions and rejects assertions outside the mapped callback", () => {
  const good = 'test("checks value", () => { expect(feature()).toBe(1); });';
  const bad = 'const helper = () => assert.equal(1, 1); test("checks value", () => {});';
  const smallPlan = { files_to_change: ["src/feature.test.ts"], review_files: ["src/feature.test.ts"], acceptance_criteria: ["checks value"] };
  const makeEvidence = (quote) => ({ schema_version: 1, file_audits: [{ path: "src/feature.test.ts", disposition: "changed", rationale: "Mapped test verifies behavior.", source_quote: original["src/feature.test.ts"].slice(0, 20), criterion_checks: [{ criterion: "checks value", test_path: "src/feature.test.ts", test_name: "checks value", test_quote: quote }] }] });
  assert.doesNotThrow(() => validateDeveloperEvidence({ plan: smallPlan, evidence: makeEvidence(good), changedFiles: ["src/feature.test.ts"], readOriginalFile: (file) => original[file], readCandidateFile: () => good }));
  assert.throws(() => validateDeveloperEvidence({ plan: smallPlan, evidence: makeEvidence(bad), changedFiles: ["src/feature.test.ts"], readOriginalFile: (file) => original[file], readCandidateFile: () => bad }), /executable inline assert\/expect assertion/);
});

test("rejects assertions that only compare hard-coded constants", () => {
  const constantAssert = 'test("checks value", () => { assert.equal(1, 1); });';
  const constantExpect = 'test("checks value", () => { expect(true).toBe(true); });';
  const smallPlan = { files_to_change: ["src/feature.test.ts"], review_files: ["src/feature.test.ts"], acceptance_criteria: ["checks value"] };
  const makeEvidence = (source) => ({ schema_version: 1, file_audits: [{ path: "src/feature.test.ts", disposition: "changed", rationale: "Mapped test verifies behavior.", source_quote: original["src/feature.test.ts"].slice(0, 20), criterion_checks: [{ criterion: "checks value", test_path: "src/feature.test.ts", test_name: "checks value", test_quote: source }] }] });
  for (const source of [constantAssert, constantExpect]) {
    assert.throws(() => validateDeveloperEvidence({
      plan: smallPlan, evidence: makeEvidence(source), changedFiles: ["src/feature.test.ts"],
      readOriginalFile: (file) => original[file], readCandidateFile: () => source,
    }), /executable inline assert\/expect assertion/);
  }
});
