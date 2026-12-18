import path from "node:path";
import { isAllowedAgentPath } from "./agent-file-policy.mjs";

const IMPORT_PATTERN = /\bfrom\s*["'](\.{1,2}\/[^"']+)["']|\bimport\s*["'](\.{1,2}\/[^"']+)["']|\bimport\s*\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)|\brequire\s*\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
const RESOLUTION_EXTENSIONS = ["", ".d.ts", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".html", ".svg", ".xml", ".txt", ".sh", ".md", ".yml", ".yaml"];
const INDEX_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];

function isTestPath(file) {
  return /(?:\.test\.|\.spec\.)/i.test(file) || /^(?:e2e|tests?|test)\//i.test(file);
}

function resolveRelativeImport(importer, specifier, tracked) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));
  const candidates = [
    ...RESOLUTION_EXTENSIONS.map((extension) => base + extension),
    ...INDEX_EXTENSIONS.map((extension) => path.posix.join(base, "index" + extension)),
  ];
  return candidates.find((candidate) => tracked.has(candidate)) || null;
}

export function validateDeterministicArchitecture(plan, trackedFiles, readFile) {
  const issues = [];
  const evidence = [];
  const tracked = new Set(Array.isArray(trackedFiles) ? trackedFiles : []);
  if (!plan || plan.planning_mode !== "owner-explicit-contract") {
    return {
      breaks_architecture: true,
      reason: "Deterministic architecture review requires a validated owner-explicit task contract.",
      suggestion: "Add a valid AGENT_TASK_CONTRACT with review_files and architecture_rationale.",
      evidence,
    };
  }
  if (!Array.isArray(plan.files_to_change) || !plan.files_to_change.length ||
      !Array.isArray(plan.review_files) || !plan.review_files.length ||
      plan.review_files.length > 12 || new Set(plan.review_files).size !== plan.review_files.length) {
    issues.push("The task contract has an empty, oversized or duplicate review_files list.");
  }
  if (typeof plan.architecture_rationale !== "string" || plan.architecture_rationale.trim().length < 20) {
    issues.push("The task contract does not provide a concrete architecture rationale.");
  }
  if (!["low", "medium", "high"].includes(plan.risk)) {
    issues.push("The task contract risk classification is invalid.");
  }

  const reviewFiles = Array.isArray(plan.review_files) ? plan.review_files : [];
  for (const file of reviewFiles) {
    if (!isAllowedAgentPath(file)) {
      issues.push("Review file is protected or unsupported: " + String(file));
      continue;
    }
    if (!tracked.has(file)) {
      issues.push("Review file is not tracked in the repository: " + file);
      continue;
    }
    let source;
    try {
      source = readFile(file);
    } catch {
      issues.push("Review file could not be read: " + file);
      continue;
    }
    if (typeof source !== "string" || Buffer.byteLength(source, "utf8") > 120000) {
      issues.push("Review file is not text or exceeds the 120 KB architecture evidence limit: " + file);
      continue;
    }
    evidence.push({ path: file, bytes: Buffer.byteLength(source, "utf8") });
    if (!/\.(?:[cm]?[jt]sx?)$/i.test(file)) continue;
    IMPORT_PATTERN.lastIndex = 0;
    for (const match of source.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1] || match[2] || match[3] || match[4];
      const resolved = resolveRelativeImport(file, specifier, tracked);
      if (!resolved) issues.push("Relative import does not resolve from " + file + ": " + specifier);
    }
  }

  const changedFiles = Array.isArray(plan.files_to_change) ? plan.files_to_change : [];
  for (const file of changedFiles) {
    if (!isAllowedAgentPath(file)) issues.push("Changed file is protected or unsupported: " + String(file));
    if (!reviewFiles.includes(file)) issues.push("Changed file is missing from review_files: " + file);
  }
  if (changedFiles.some(isTestPath) && !reviewFiles.some((file) => !isTestPath(file))) {
    issues.push("Test-only changes must include at least one production implementation file in review_files.");
  }
  const codeChanges = changedFiles.some((file) =>
    /\.(?:[cm]?[jt]sx?|mjs|cjs|json|css|ya?ml|html|svg|xml|sh)$/i.test(file) && !isTestPath(file),
  );
  const hasTestEvidence = reviewFiles.some(isTestPath);
  if (codeChanges && !hasTestEvidence && plan.risk === "low") {
    issues.push("Low-risk code changes require a relevant test file in review_files or an explicit medium-risk owner review.");
  }
  if (plan.risk === "high") {
    issues.push("High-risk tasks require a manual architecture decision and cannot use the deterministic approval fast path.");
  }

  return {
    breaks_architecture: issues.length > 0,
    reason: issues.length ? issues.join(" ") : "Owner contract, allowed paths, tracked review evidence and relative imports passed deterministic architecture checks.",
    suggestion: issues.length ? "Correct the contract scope or request manual architecture review before implementation." : "Proceed within the exact owner-authored file allowlist; the independent QA and Security gates remain mandatory.",
    mode: "deterministic-owner-contract",
    risk: plan.risk,
    requires_owner_review: plan.risk === "medium",
    contract_sha256: plan.task_contract_sha256 || null,
    files_to_change: changedFiles,
    review_files: reviewFiles,
    evidence,
  };
}
