import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  readSafeAuditFile,
  redactSensitiveLines,
  runAppAudit,
} from "./app-audit-agent.mjs";
import { fetchAgentModel } from "./model-provider.mjs";

const SEVERITY_ORDER = Object.freeze(["critical", "high", "medium", "low", "info"]);
const EVIDENCE_PROMPT = [
  "",
  "Phase 7 evidence requirements:",
  "- Every finding MUST cite one exact, non-empty, 1-based source line from the supplied files.",
  "- The line field MUST be an integer; do not use null.",
  "- Do not cite a redacted line or infer evidence from a file that was not supplied.",
  "- If no exact source line supports an observation, omit that finding and explain the limitation in coverage_gaps.",
  "- Keep each finding's details and recommendation proportional to the cited source evidence.",
].join("\n");

function assertReportShape(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new Error("Phase 7 requires a validated App Audit report object.");
  }
  if (!Array.isArray(report.findings) || !report.context || typeof report.context !== "object") {
    throw new Error("Phase 7 received an invalid App Audit report structure.");
  }
}

export async function buildEvidenceBackedReport(report, {
  readFile = readSafeAuditFile,
  cwd = process.cwd(),
} = {}) {
  assertReportShape(report);
  if (typeof readFile !== "function") throw new Error("Phase 7 evidence verification requires a readFile function.");

  const sourceCache = new Map();
  const findings = [];

  for (const [index, finding] of report.findings.entries()) {
    if (!finding || typeof finding !== "object" || Array.isArray(finding)) {
      throw new Error("Phase 7 finding " + index + " is not a valid object.");
    }
    if (typeof finding.file !== "string" || !Number.isInteger(finding.line) || finding.line < 1) {
      throw new Error("Phase 7 finding " + index + " must reference an exact positive source line.");
    }

    let lines = sourceCache.get(finding.file);
    if (!lines) {
      let source;
      try {
        source = await readFile(cwd, finding.file);
      } catch {
        throw new Error("Phase 7 could not safely read a cited source file.");
      }
      if (typeof source !== "string") throw new Error("Phase 7 source reader must return UTF-8 text.");
      lines = redactSensitiveLines(source).split(/\r?\n/);
      sourceCache.set(finding.file, lines);
    }

    if (finding.line > lines.length) {
      throw new Error("Phase 7 finding " + index + " cites a line outside the supplied source file.");
    }

    const sourceLine = lines[finding.line - 1];
    const excerpt = sourceLine.trim();
    if (!excerpt || /^\[REDACTED:/i.test(excerpt)) {
      throw new Error("Phase 7 finding " + index + " cites an empty or redacted source line.");
    }

    findings.push({
      ...finding,
      evidence: {
        line: finding.line,
        excerpt: excerpt.slice(0, 500),
        verification: "exact_sanitized_source_line",
      },
    });
  }

  const severityCounts = Object.fromEntries(SEVERITY_ORDER.map((severity) => [severity, 0]));
  for (const finding of findings) {
    if (!Object.hasOwn(severityCounts, finding.severity)) {
      throw new Error("Phase 7 received an unsupported finding severity.");
    }
    severityCounts[finding.severity] += 1;
  }

  const candidateFiles = Number.isInteger(report.context.candidate_files)
    ? report.context.candidate_files
    : 0;
  const includedFiles = Number.isInteger(report.context.included_files)
    ? report.context.included_files
    : 0;
  if (candidateFiles < includedFiles || includedFiles < 0) {
    throw new Error("Phase 7 received inconsistent audit coverage metrics.");
  }

  const coverageGapCount = Array.isArray(report.coverage_gaps) ? report.coverage_gaps.length : 0;
  const excludedFiles = candidateFiles - includedFiles;
  const coverageStatus = coverageGapCount > 0 || excludedFiles > 0 ? "partial" : "complete";
  const highestSeverity = SEVERITY_ORDER.find((severity) => severityCounts[severity] > 0) ?? "none";

  return {
    ...report,
    schema_version: 2,
    findings,
    risk_summary: {
      total_findings: findings.length,
      severity_counts: severityCounts,
      highest_severity: highestSeverity,
    },
    coverage_summary: {
      status: coverageStatus,
      candidate_files: candidateFiles,
      included_files: includedFiles,
      excluded_candidate_files: excludedFiles,
      coverage_gap_count: coverageGapCount,
    },
    evidence_validation: {
      method: "exact_sanitized_source_line",
      verified_findings: findings.length,
      total_findings: findings.length,
    },
  };
}

export async function runPhase7AppAudit({
  env = process.env,
  cwd = process.cwd(),
  outputPath = env.APP_AUDIT_REPORT_PATH,
  auditRunner = runAppAudit,
  readFile = readSafeAuditFile,
  fetchModel = fetchAgentModel,
  writeReport = fs.writeFile,
} = {}) {
  if (typeof auditRunner !== "function" || typeof fetchModel !== "function" || typeof writeReport !== "function") {
    throw new Error("Phase 7 App Audit dependencies are invalid.");
  }

  const result = await auditRunner({
    env,
    cwd,
    outputPath,
    readFile: (filePath) => readFile(cwd, filePath),
    fetchModel: (request) => fetchModel({
      ...request,
      systemPrompt: request.systemPrompt + EVIDENCE_PROMPT,
    }),
    writeFile: async () => {},
  });

  const report = await buildEvidenceBackedReport(result.report, { readFile, cwd });
  const absoluteOutput = path.resolve(cwd, outputPath);
  await fs.mkdir(path.dirname(absoluteOutput), { recursive: true });
  await writeReport(absoluteOutput, JSON.stringify(report, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });

  return { report, outputPath: absoluteOutput };
}

const isDirectExecution = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  runPhase7AppAudit().then(({ report, outputPath }) => {
    console.log("APP_AUDIT_PHASE7_COMPLETE " + JSON.stringify({
      provider: report.provider,
      model: report.model,
      finding_count: report.findings.length,
      highest_severity: report.risk_summary.highest_severity,
      coverage_status: report.coverage_summary.status,
      verified_findings: report.evidence_validation.verified_findings,
      report_path: outputPath,
      advisory_only: report.advisory_only,
      decision_authority: report.decision_authority,
    }));
  }).catch((error) => {
    const errorName = error instanceof Error && /^[A-Za-z]+Error$/.test(error.name)
      ? error.name
      : "UnknownError";
    console.error("APP_AUDIT_PHASE7_FAILED " + errorName);
    process.exitCode = 1;
  });
}
