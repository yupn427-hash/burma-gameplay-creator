import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  collectAuditContext,
  redactSensitiveLines,
  readSafeAuditFile,
  runAppAudit,
  validateAuditReport,
} from "./app-audit-agent.mjs";

test("excludes environment, secret, token, password, API-key and protected integration paths", async () => {
  const trackedFiles = [
    "package.json", ".env", ".env.production", "src/lib/secrets.ts",
    "src/lib/access-token.ts", "src/lib/api-key.ts", "src/lib/password-store.ts",
    "src/lib/supabase/client.ts", "src/lib/tokens.ts", "src/routes/_authenticated/account.tsx", "src/routes/home.tsx",
  ];
  const reads = [];
  const result = await collectAuditContext({
    trackedFiles,
    readFile: async (file) => { reads.push(file); return "export const safe = true;"; },
  });
  assert.deepEqual(reads, ["package.json", "src/routes/home.tsx"]);
  assert.deepEqual(result.files.map((file) => file.path), ["package.json", "src/routes/home.tsx"]);
});

test("refuses symlinked audit files that could redirect an allowlisted path to secrets", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "app-audit-safe-read-"));
  try {
    await fs.mkdir(path.join(root, "src", "routes"), { recursive: true });
    await fs.writeFile(path.join(root, ".env"), "PRIVATE_VALUE=must-not-be-read");
    await fs.symlink(path.join(root, ".env"), path.join(root, "src", "routes", "home.tsx"));
    await assert.rejects(readSafeAuditFile(root, "src/routes/home.tsx"), /regular, non-symlink/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("redacts sensitive keyword lines and known credential literals before model submission", () => {
  const source = [
    "const visible = true;",
    "const GEMINI_API_KEY = \\"example-not-a-real-key\\";",
    "const sessionToken = \\"example-token-value\\";",
    "password: \\"example-password\\"",
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
    "const googleKey = \\"AIza12345678901234567890123456789012345\\";",
    "const stillVisible = 7;",
  ].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.match(redacted, /const visible = true;/);
  assert.match(redacted, /const stillVisible = 7;/);
  assert.doesNotMatch(redacted, /example-not-a-real-key|example-token-value|example-password|abcdefghijklmnopqrstuvwxyz012345|AIza12345678901234567890123456789012345/);
  assert.equal((redacted.match(/\[REDACTED: sensitive line\]/g) || []).length, 5);
});

test("redacts complete PEM private-key blocks and structured multi-line credential values", () => {
  const source = [
    "const privateKey = {",
    "  first: \"sensitive-one}\",",
    "  second: \"sensitive-two\"",
    "};",
    "-----BEGIN PRIVATE KEY-----",
    "BASE64_PRIVATE_KEY_MATERIAL",
    "-----END PRIVATE KEY-----",
    "const safe = true;",
  ].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.doesNotMatch(redacted, /sensitive-one|sensitive-two|BASE64_PRIVATE_KEY_MATERIAL/);
  assert.match(redacted, /const safe = true;/);
});

test("redacts every line of a multiline secret assignment through its terminator", () => {
  const source = ["const API_KEY =", '  "multiline-secret-value";', "const safeAfterAssignment = true;"].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.doesNotMatch(redacted, /multiline-secret-value/);
  assert.match(redacted, /const safeAfterAssignment = true;/);
  assert.equal((redacted.match(/\[REDACTED: sensitive multi-line value\]/g) || []).length, 1);
});

test("redacts backtick template literal continuation through the closing backtick", () => {
  const source = ["const password = \u0060first-secret-line", "second-secret-line", "third-secret-line\u0060;", "const safeAfterTemplate = true;"].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.doesNotMatch(redacted, /first-secret-line|second-secret-line|third-secret-line/);
  assert.match(redacted, /const safeAfterTemplate = true;/);
  assert.equal((redacted.match(/\[REDACTED: sensitive multi-line value\]/g) || []).length, 2);
});

test("detects password aliases including passwd, pwd and passphrase", () => {
  const aliases = ["password", "passwd", "pwd", "passphrase", "secret", "token", "api_key", "auth", "credential"];
  for (const alias of aliases) {
    const source = "const " + alias + ' = "alias-secret-value";\nconst safe = true;';
    const redacted = redactSensitiveLines(source);
    assert.doesNotMatch(redacted, /alias-secret-value/);
    assert.match(redacted, /const safe = true;/);
  }
});

test("fails closed for an uncertain multiline secret assignment", () => {
  const source = ["const credential =", "  getSecretValue()", "const safeButUncertain = true;"].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.doesNotMatch(redacted, /getSecretValue|safeButUncertain/);
  assert.equal((redacted.match(/\[REDACTED: sensitive multi-line value\]/g) || []).length, 2);
});


test("fails closed for template literals containing interpolation", () => {
  const source = [
    "const password = \u0060secret \u0024{",
    "  nestedSecretValue",
    "}\u0060;",
    "const safeAfterInterpolation = true;",
  ].join("\n");
  const redacted = redactSensitiveLines(source);
  assert.doesNotMatch(redacted, /nestedSecretValue|safeAfterInterpolation/);
});

test("bounds file count, individual file size and total context size without sending truncated files", async () => {
  const result = await collectAuditContext({
    trackedFiles: ["package.json", "tsconfig.json", "src/routes/a.tsx", "src/routes/b.tsx"],
    maxFiles: 3,
    maxFileBytes: 20,
    maxTotalBytes: 35,
    readFile: async (file) => {
      if (file === "package.json") return "x".repeat(21);
      if (file === "tsconfig.json") return "small";
      return "small-content";
    },
  });
  assert.equal(result.metrics.candidate_files, 3);
  assert.equal(result.files.length, 2);
  assert.ok(result.metrics.included_bytes <= 35);
  assert.ok(result.coverage_gaps.some((gap) => gap.reason === "file_exceeds_per_file_limit"));
});

test("rejects audit findings that cite files outside the submitted context or invalid line numbers", () => {
  const included = [{ path: "src/routes/home.tsx", line_count: 5 }];
  const base = {
    summary: "One observation.",
    findings: [{
      severity: "medium", category: "reliability", file: "src/routes/home.tsx", line: 2,
      title: "Missing error branch",
      details: "A failed request is not handled in this path.",
      evidence_summary: "The request result is consumed without a failure branch.",
      recommendation: "Add explicit error handling.",
    }],
    recommendations: [], coverage_gaps: [],
  };
  assert.equal(validateAuditReport(base, included).findings.length, 1);
  assert.throws(() => validateAuditReport({
    ...base, findings: [{ ...base.findings[0], file: ".env" }],
  }, included), /outside the supplied context/);
  assert.throws(() => validateAuditReport({
    ...base, findings: [{ ...base.findings[0], line: 6 }],
  }, included), /invalid source line/);
});

test("rejects QA-gate or merge-decision fields from model output", () => {
  assert.throws(() => validateAuditReport({
    summary: "Looks good.", findings: [], recommendations: [], coverage_gaps: [], gate: "PASS",
  }, []), /workflow or QA gate decision/);
});

test("runs only the Gemini route and writes an advisory report outside the repository", async () => {
  let capturedRequest;
  let written;
  const outputPath = "/tmp/app-audit-report.json";
  const result = await runAppAudit({
    cwd: "/workspace/repository",
    outputPath,
    env: { GEMINI_API_KEY: "test-gemini-key", GITHUB_SHA: "a".repeat(40) },
    trackedFiles: ["package.json", "src/routes/home.tsx"],
    readFile: async (file) => file === "package.json"
      ? "{\\"name\\":\\"test-app\\"}"
      : "const apiKey = \\"must-not-leave-this-file\\";\\nexport const page = true;",
    fetchModel: async (request) => {
      capturedRequest = request;
      return {
        response: { ok: true, status: 200 },
        payload: { candidates: [{ content: { parts: [{ text: JSON.stringify({
          summary: "One advisory observation.",
          findings: [{
            severity: "low", category: "maintainability", file: "src/routes/home.tsx", line: 2,
            title: "Simplify page declaration",
            details: "The page declaration can be made easier to maintain.",
            evidence_summary: "The supplied source shows a simple page declaration.",
            recommendation: "Keep the page module focused.",
          }],
          recommendations: ["Review route-level responsibilities."],
          coverage_gaps: [],
        }) }] } }] },
      };
    },
    writeFile: async (file, content, options) => { written = { file, content, options }; },
  });

  assert.equal(capturedRequest.provider, "gemini");
  assert.equal(capturedRequest.apiKey, "test-gemini-key");
  assert.doesNotMatch(capturedRequest.inputText, /must-not-leave-this-file/);
  assert.match(capturedRequest.inputText, /\[REDACTED: sensitive line\]/);
  assert.equal(result.report.advisory_only, true);
  assert.equal(result.report.decision_authority, "none");
  assert.equal(result.report.provider, "gemini");
  assert.equal(result.report.findings.length, 1);
  assert.equal(written.file, outputPath);
  assert.equal(written.options.mode, 0o600);
  assert.doesNotMatch(written.content, /must-not-leave-this-file/);
});

test("fails closed when Gemini fails and never tries another provider", async () => {
  let calls = 0;
  await assert.rejects(runAppAudit({
    cwd: "/workspace/repository",
    outputPath: "/tmp/app-audit-failure.json",
    env: { GEMINI_API_KEY: "test-gemini-key" },
    trackedFiles: ["package.json"],
    readFile: async () => "{}",
    fetchModel: async () => {
      calls += 1;
      return { response: { ok: false, status: 429 }, payload: { error: { message: "quota" } } };
    },
    writeFile: async () => assert.fail("A failed Gemini request must not write a report."),
  }), /no alternate provider/);
  assert.equal(calls, 1);
});

test("refuses to write an audit report inside the checked-out repository", async () => {
  await assert.rejects(runAppAudit({
    cwd: "/workspace/repository",
    outputPath: "/workspace/repository/audit.json",
    env: { GEMINI_API_KEY: "test-gemini-key" },
    trackedFiles: ["package.json"],
    readFile: async () => "{}",
    fetchModel: async () => assert.fail("Must reject output path before calling Gemini."),
  }), /outside the checked-out repository/);
});
