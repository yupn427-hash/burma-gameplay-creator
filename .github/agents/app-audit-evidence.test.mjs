import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEvidenceBackedReport,
  runPhase7AppAudit,
} from "./app-audit-evidence.mjs";

function createReport(overrides = {}) {
  return {
    schema_version: 1,
    advisory_only: true,
    decision_authority: "none",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    context: {
      candidate_files: 4,
      included_files: 3,
      included_bytes: 240,
      redacted_lines: 1,
    },
    summary: "One source-backed observation.",
    findings: [{
      severity: "high",
      category: "reliability",
      file: "src/routes/home.tsx",
      line: 2,
      title: "Unhandled request failure",
      details: "The request result is consumed without checking its failure state.",
      evidence_summary: "The cited source line reads the request result.",
      recommendation: "Handle the request failure before consuming the result.",
    }],
    recommendations: ["Add explicit request failure handling."],
    coverage_gaps: ["src/lib/large-file.ts: file_exceeds_per_file_limit"],
    limitations: ["Read-only static source review."],
    ...overrides,
  };
}

test("attaches exact sanitized source-line evidence to each finding", async () => {
  const report = await buildEvidenceBackedReport(createReport(), {
    cwd: "/repo",
    readFile: async (cwd, filePath) => {
      assert.equal(cwd, "/repo");
      assert.equal(filePath, "src/routes/home.tsx");
      return "export async function load() {\n  const result = await fetchData();\n  return result;\n}";
    },
  });

  assert.equal(report.schema_version, 2);
  assert.deepEqual(report.findings[0].evidence, {
    line: 2,
    excerpt: "const result = await fetchData();",
    verification: "exact_sanitized_source_line",
  });
  assert.equal(report.evidence_validation.verified_findings, 1);
  assert.equal(report.evidence_validation.total_findings, 1);
});

test("rejects findings without a positive exact source line", async () => {
  const report = createReport({
    findings: [{ ...createReport().findings[0], line: null }],
  });
  await assert.rejects(
    buildEvidenceBackedReport(report, { readFile: async () => "const value = true;" }),
    /exact positive source line/,
  );
});

test("rejects a finding that cites a line beyond the source file", async () => {
  const report = createReport({
    findings: [{ ...createReport().findings[0], line: 4 }],
  });
  await assert.rejects(
    buildEvidenceBackedReport(report, { readFile: async () => "one\ntwo" }),
    /outside the supplied source file/,
  );
});

test("rejects empty or redacted source lines as evidence", async () => {
  const report = createReport({
    findings: [{ ...createReport().findings[0], line: 2 }],
  });
  await assert.rejects(
    buildEvidenceBackedReport(report, {
      readFile: async () => "const safe = true;\n[REDACTED: sensitive line]",
    }),
    /empty or redacted source line/,
  );
});

test("uses sanitized source text and never includes a secret-bearing source line", async () => {
  const base = createReport();
  const report = await buildEvidenceBackedReport({
    ...base,
    findings: [{ ...base.findings[0], line: 1 }],
  }, {
    readFile: async () => 'const safe = true;\nconst password = "private-value";',
  });
  assert.doesNotMatch(JSON.stringify(report.findings[0].evidence), /private-value/);
  assert.equal(report.findings[0].evidence.excerpt, "const safe = true;");
});

test("computes deterministic severity and partial-coverage summaries", async () => {
  const base = createReport();
  const report = await buildEvidenceBackedReport({
    ...base,
    findings: [
      ...base.findings,
      { ...base.findings[0], severity: "critical", line: 1 },
      { ...base.findings[0], severity: "low", line: 3 },
    ],
    coverage_gaps: ["one", "two"],
  }, {
    readFile: async () => "line one\nline two\nline three",
  });

  assert.deepEqual(report.risk_summary, {
    total_findings: 3,
    severity_counts: { critical: 1, high: 1, medium: 0, low: 1, info: 0 },
    highest_severity: "critical",
  });
  assert.deepEqual(report.coverage_summary, {
    status: "partial",
    candidate_files: 4,
    included_files: 3,
    excluded_candidate_files: 1,
    coverage_gap_count: 2,
  });
});

test("reports complete coverage when every candidate file was included without gaps", async () => {
  const report = await buildEvidenceBackedReport(createReport({
    context: { candidate_files: 1, included_files: 1 },
    coverage_gaps: [],
    findings: [],
  }));
  assert.deepEqual(report.coverage_summary, {
    status: "complete",
    candidate_files: 1,
    included_files: 1,
    excluded_candidate_files: 0,
    coverage_gap_count: 0,
  });
  assert.equal(report.risk_summary.highest_severity, "none");
});

test("fails closed when coverage metrics are inconsistent", async () => {
  await assert.rejects(
    buildEvidenceBackedReport(createReport({
      context: { candidate_files: 1, included_files: 2 },
    }), {
      readFile: async () => "line one\\nline two",
    }),
    /inconsistent audit coverage metrics/,
  );
});

test("Phase 7 appends evidence requirements and writes only the evidence-backed report", async () => {
  const report = createReport({
    context: { candidate_files: 1, included_files: 1 },
    coverage_gaps: [],
  });
  let capturedRequest;
  let written;
  const result = await runPhase7AppAudit({
    cwd: "/repo",
    env: { GEMINI_API_KEY: "test-key", APP_AUDIT_REPORT_PATH: "/tmp/phase7-audit.json" },
    auditRunner: async (options) => {
      assert.equal(typeof options.writeFile, "function");
      await options.fetchModel({ provider: "gemini", systemPrompt: "Existing audit rules." });
      return { report, outputPath: "/tmp/phase7-audit.json" };
    },
    fetchModel: async (request) => {
      capturedRequest = request;
      return { response: { ok: true, status: 200 }, payload: {} };
    },
    readFile: async (cwd, filePath) => {
      assert.equal(cwd, "/repo");
      assert.equal(filePath, "src/routes/home.tsx");
      return "line one\nconst result = await fetchData();";
    },
    writeReport: async (filePath, content, options) => {
      written = { filePath, content, options };
    },
  });

  assert.match(capturedRequest.systemPrompt, /MUST cite one exact, non-empty, 1-based source line/);
  assert.equal(result.report.schema_version, 2);
  assert.equal(result.report.findings[0].evidence.line, 2);
  assert.equal(written.filePath, "/tmp/phase7-audit.json");
  assert.equal(written.options.mode, 0o600);
  assert.match(written.content, /"evidence_validation"/);
});
