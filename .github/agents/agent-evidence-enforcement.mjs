import ts from "typescript";
import { isAllowedAgentPath } from "./agent-file-policy.mjs";

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function uniqueStrings(values) {
  return Array.isArray(values) &&
    values.every(nonEmpty) &&
    new Set(values.map((value) => value.trim())).size === values.length;
}

function isTestPath(file) {
  return /(?:\.test\.|\.spec\.)/i.test(file) || /^(?:e2e|tests?|test)\//i.test(file);
}

function assertPlan(plan) {
  if (!plan || !Array.isArray(plan.files_to_change) || plan.files_to_change.length < 1 ||
      plan.files_to_change.length > 5 || !uniqueStrings(plan.files_to_change) ||
      !Array.isArray(plan.review_files) || plan.review_files.length < 1 ||
      plan.review_files.length > 12 || !uniqueStrings(plan.review_files) ||
      !Array.isArray(plan.acceptance_criteria) || plan.acceptance_criteria.length < 1 ||
      plan.acceptance_criteria.length > 20 || !uniqueStrings(plan.acceptance_criteria)) {
    throw new Error("Evidence enforcement requires a complete plan with unique change paths, review paths and acceptance criteria.");
  }
  for (const file of [...plan.files_to_change, ...plan.review_files]) {
    if (!isAllowedAgentPath(file)) throw new Error("Evidence plan contains a protected or unsupported path: " + file);
  }
  if (plan.files_to_change.some((file) => !plan.review_files.includes(file))) {
    throw new Error("Every implementation path must also be included in review_files.");
  }
}

function assertEvidenceShape(plan, evidence) {
  assertPlan(plan);
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence) ||
      evidence.schema_version !== 1 || !Array.isArray(evidence.file_audits) ||
      evidence.file_audits.length !== plan.review_files.length) {
    throw new Error("Developer evidence must contain one file audit for every planned review file.");
  }

  const auditPaths = evidence.file_audits.map((audit) => audit?.path);
  if (!uniqueStrings(auditPaths) ||
      plan.review_files.some((file) => !auditPaths.includes(file)) ||
      auditPaths.some((file) => !plan.review_files.includes(file))) {
    throw new Error("Developer evidence file audits must exactly match the immutable review_files list.");
  }

  const coveredCriteria = [];
  for (const audit of evidence.file_audits) {
    if (!["changed", "unchanged"].includes(audit.disposition) ||
        !nonEmpty(audit.rationale) || !nonEmpty(audit.source_quote) ||
        !Array.isArray(audit.criterion_checks)) {
      throw new Error("Each file audit requires a disposition, rationale, exact source quote and criterion_checks array: " + audit.path);
    }
    if (audit.criterion_checks.length > plan.acceptance_criteria.length) {
      throw new Error("File audit contains too many criterion checks: " + audit.path);
    }
    for (const check of audit.criterion_checks) {
      if (!check || !plan.acceptance_criteria.includes(check.criterion) ||
          !nonEmpty(check.test_path) || !isTestPath(check.test_path) ||
          !plan.review_files.includes(check.test_path) ||
          !nonEmpty(check.test_name) || !nonEmpty(check.test_quote) || !check.test_quote.includes(check.test_name)) {
        throw new Error("Criterion evidence must map to an exact planned test path, test name and source quote: " + audit.path);
      }
      coveredCriteria.push(check.criterion);
    }
  }

  const duplicates = coveredCriteria.filter((criterion, index) => coveredCriteria.indexOf(criterion) !== index);
  if (duplicates.length) {
    throw new Error("Each acceptance criterion must have exactly one authoritative test mapping: " + [...new Set(duplicates)].join("; "));
  }
  const missing = plan.acceptance_criteria.filter((criterion) => !coveredCriteria.includes(criterion));
  if (missing.length) {
    throw new Error("Developer evidence does not map every acceptance criterion to a test: " + missing.join("; "));
  }
}

function rootIdentifier(expression) {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression) || ts.isCallExpression(expression) || ts.isNonNullExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isParenthesizedExpression(expression)) return rootIdentifier(expression.expression);
  return null;
}
function isTestDeclarationCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const expression = node.expression;
  if (ts.isIdentifier(expression)) return expression.text === 'test' || expression.text === 'it';
  return ts.isPropertyAccessExpression(expression) && (expression.name.text === 'test' || expression.name.text === 'it');
}
function hasRuntimeSubject(expression) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (ts.isIdentifier(node) && !["undefined", "NaN", "Infinity"].includes(node.text)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(expression);
  return found;
}

function isMeaningfulAssertionCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const root = rootIdentifier(node.expression);
  if (root === "expect" && ts.isPropertyAccessExpression(node.expression) &&
      /^to[A-Z]/.test(node.expression.name.text)) {
    let receiver = node.expression.expression;
    while (ts.isPropertyAccessExpression(receiver) &&
        ["not", "resolves", "rejects"].includes(receiver.name.text)) {
      receiver = receiver.expression;
    }
    return ts.isCallExpression(receiver) && rootIdentifier(receiver.expression) === "expect" &&
      receiver.arguments.length > 0 && hasRuntimeSubject(receiver.arguments[0]);
  }
  if (root === "assert" && node.arguments.length > 0) {
    const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
    const methods = new Set([
      "ok", "equal", "strictEqual", "deepEqual", "deepStrictEqual",
      "notEqual", "notStrictEqual", "notDeepEqual", "notDeepStrictEqual",
      "match", "doesNotMatch", "throws", "rejects", "doesNotThrow", "ifError"
    ]);
    return (methods.has(method) || ts.isIdentifier(node.expression)) &&
      hasRuntimeSubject(node.arguments[0]);
  }
  return false;
}

function callbackHasAssertion(callback) {
  if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) return false;
  let found = false;
  function visit(node) {
    if (found) return;
    if (node !== callback.body && (ts.isFunctionLike(node) || ts.isArrowFunction(node))) return;
    if (isMeaningfulAssertionCall(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(callback.body);
  return found;
}
function hasMeaningfulTestAssertion(source, testName, fileName = 'mapped-test.ts') {
  if (typeof source !== 'string' || !nonEmpty(testName)) return false;
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (sourceFile.parseDiagnostics.length) return false;
  let matches = 0; let valid = false;
  function visit(node) {
    if (isTestDeclarationCall(node)) {
      const title = node.arguments[0];
      if (title && (ts.isStringLiteral(title) || ts.isNoSubstitutionTemplateLiteral(title)) && title.text === testName) {
        matches += 1;
        const callback = node.arguments.find(argument => ts.isArrowFunction(argument) || ts.isFunctionExpression(argument));
        valid = callbackHasAssertion(callback);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return matches === 1 && valid;
}

export function validateDeveloperEvidence({ plan, evidence, changedFiles, readOriginalFile, readCandidateFile } = {}) {
  assertEvidenceShape(plan, evidence);
  if (!Array.isArray(changedFiles) || changedFiles.some((file) => typeof file !== "string") ||
      typeof readOriginalFile !== "function" || typeof readCandidateFile !== "function") {
    throw new Error("Developer evidence validation requires changedFiles and an original-source reader.");
  }
  const changed = [...new Set(changedFiles)].sort();
  if (changed.length !== changedFiles.length ||
      changed.some((file) => !plan.files_to_change.includes(file))) {
    throw new Error("Actual DEV changes must be a unique subset of the exact PM files_to_change allowlist.");
  }

  for (const audit of evidence.file_audits) {
    const expectedDisposition = changed.includes(audit.path) ? "changed" : "unchanged";
    if (audit.disposition !== expectedDisposition) {
      throw new Error("DEV file disposition does not match the actual patch for " + audit.path + ".");
    }
    const original = readOriginalFile(audit.path);
    if (typeof original !== "string" || !original.includes(audit.source_quote)) {
      throw new Error("DEV audit quote is not present verbatim in the original source file: " + audit.path);
    }
    for (const check of audit.criterion_checks) {
      const testSource = readCandidateFile(check.test_path);
      if (typeof testSource !== "string" || !testSource.includes(check.test_quote)) {
        throw new Error("DEV test quote is not present verbatim in the candidate test file: " + check.test_path);
      }
      if (!hasMeaningfulTestAssertion(testSource, check.test_name, check.test_path)) {
        throw new Error("Mapped test must contain an executable inline assert/expect assertion in its exact test callback: " + check.test_path + " :: " + check.test_name);
      }
    }
  }

  return {
    schema_version: 1,
    task_issue_number: Number(plan.task_issue_number || 0) || null,
    base_sha: nonEmpty(evidence.base_sha) ? evidence.base_sha : null,
    changed_files: changed,
    reviewed_files: [...plan.review_files],
    acceptance_criteria: [...plan.acceptance_criteria],
    criterion_test_mappings: evidence.file_audits.flatMap((audit) =>
      audit.criterion_checks.map((check) => ({
        criterion: check.criterion,
        test_path: check.test_path,
        test_name: check.test_name,
        test_quote: check.test_quote,
      }))
    ),
    file_audits: evidence.file_audits.map((audit) => ({
      path: audit.path,
      disposition: audit.disposition,
      rationale: audit.rationale.trim(),
      source_quote: audit.source_quote,
      criterion_checks: audit.criterion_checks,
    })),
  };
}


function normalizeTestPath(value) {
  return typeof value === "string" ? value.replace(/\\/g, "/").replace(/^\.\//, "") : "";
}

function flattenNodeTestResults(nodes, output = []) {
  if (!Array.isArray(nodes)) return output;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.type === "test") output.push(node);
    flattenNodeTestResults(node.children, output);
  }
  return output;
}

function findMappedTestResult(check, testResults) {
  const testPath = normalizeTestPath(check.test_path);
  if (testPath.endsWith(".mjs")) {
    const nodeResult = testResults?.node?.[testPath];
    if (!nodeResult || typeof nodeResult !== "object" || !Array.isArray(nodeResult.tests)) {
      return { status: "missing", reason: "Structured Node test result is missing for the mapped test file." };
    }
    const matches = flattenNodeTestResults(nodeResult.tests).filter((item) => item.name === check.test_name);
    if (matches.length !== 1) {
      return { status: "ambiguous", reason: matches.length ? "Mapped Node test name is ambiguous in its test file." : "Mapped Node test name was not found in the structured Node test result." };
    }
    return {
      status: matches[0].status,
      reason: matches[0].status === "passed" ? "Exact mapped Node test reported passed." : "Exact mapped Node test status is " + String(matches[0].status || "unknown") + ".",
    };
  }

  const suites = testResults?.vitest?.testResults;
  if (!Array.isArray(suites)) {
    return { status: "missing", reason: "Structured Vitest JSON results are missing or malformed." };
  }
  const matchingSuites = suites.filter((suite) => {
    const suitePath = normalizeTestPath(suite?.name);
    return suitePath === testPath || suitePath.endsWith("/" + testPath);
  });
  const assertions = matchingSuites.flatMap((suite) =>
    Array.isArray(suite.assertionResults) ? suite.assertionResults : []
  ).filter((item) => item.title === check.test_name);
  if (assertions.length !== 1) {
    return { status: "ambiguous", reason: assertions.length ? "Mapped Vitest test title is ambiguous in its test file." : "Mapped Vitest test title was not found in the structured result for its test file." };
  }
  return {
    status: assertions[0].status,
    reason: assertions[0].status === "passed" ? "Exact mapped Vitest test reported passed." : "Exact mapped Vitest test status is " + String(assertions[0].status || "unknown") + ".",
  };
}

export function evaluateAcceptanceEvidence({ plan, evidence, testStatus, testLog, testResults, readFile } = {}) {
  const blockers = [];
  try {
    assertEvidenceShape(plan, evidence);
  } catch (error) {
    return { passed: false, total: Array.isArray(plan?.acceptance_criteria) ? plan.acceptance_criteria.length : 0, verifiedCount: 0, blockers: [String(error?.message || error)], items: [] };
  }
  const validTestStatus = (typeof testStatus === "number" && Number.isInteger(testStatus)) ||
    (typeof testStatus === "string" && testStatus.trim().length > 0 && Number.isInteger(Number(testStatus)));
  const exitCode = validTestStatus ? Number(testStatus) : Number.NaN;
  if (!validTestStatus) blockers.push("The final test process did not provide a valid exit code.");
  else if (exitCode !== 0) blockers.push("The final test suite failed with exit code " + String(testStatus) + ".");
  if (typeof testLog !== "string" || !testLog.trim()) blockers.push("The final test log is missing.");
  if (!testResults || typeof testResults !== "object" || !testResults.vitest || typeof testResults.vitest !== "object" ||
      !Array.isArray(testResults.vitest.testResults) || !testResults.node || typeof testResults.node !== "object") {
    blockers.push("Structured test results for both configured test runners are required.");
  }
  if (typeof readFile !== "function") blockers.push("The final source reader is unavailable.");

  const mappingByCriterion = new Map();
  for (const audit of evidence.file_audits) {
    for (const check of audit.criterion_checks) mappingByCriterion.set(check.criterion, { ...check, auditPath: audit.path });
  }

  const items = plan.acceptance_criteria.map((criterion) => {
    const check = mappingByCriterion.get(criterion);
    if (!check) return { criterion, status: "untested", reason: "No test mapping was supplied." };
    let sourceValid = false;
    try {
      const source = readFile(check.test_path);
      sourceValid = typeof source === "string" && source.includes(check.test_quote) && hasMeaningfulTestAssertion(source, check.test_name, check.test_path);
    } catch {
      sourceValid = false;
    }
    const observed = testResults && typeof testResults === "object"
      ? findMappedTestResult(check, testResults)
      : { status: "missing", reason: "Structured test results are unavailable." };
    const passed = exitCode === 0 && sourceValid && observed.status === "passed";
    return {
      criterion,
      status: passed ? "passed" : "not_verified",
      test_path: check.test_path,
      test_name: check.test_name,
      source_quote_verified: sourceValid,
      assertion_verified: sourceValid,
      test_status: observed.status,
      reason: passed ? "Mapped source quote exists and the exact test passed in its matching test file." :
        (!sourceValid ? "Mapped test quote is missing or the exact test callback has no executable inline assert/expect assertion." : observed.reason),
    };
  });

  const verifiedCount = items.filter((item) => item.status === "passed").length;
  const passed = blockers.length === 0 && verifiedCount === plan.acceptance_criteria.length;
  if (verifiedCount !== plan.acceptance_criteria.length) {
    blockers.push("Acceptance evidence is incomplete: " + verifiedCount + "/" + plan.acceptance_criteria.length + " criteria verified.");
  }
  return { passed, total: plan.acceptance_criteria.length, verifiedCount, blockers, items };
}
