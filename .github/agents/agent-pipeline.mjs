export const CORE_AGENT_ROLES = Object.freeze([
  "chief",
  "developer",
  "independent_reviewer",
]);

export const ON_DEMAND_SPECIALISTS = Object.freeze([
  "research",
  "product_design",
  "database",
  "devops",
  "performance",
]);

export const DEVELOPER_RESPONSE_SCHEMA = Object.freeze({
  type: "OBJECT",
  required: ["outcome", "files", "notes", "no_change_evidence"],
  properties: {
    outcome: { type: "STRING", enum: ["changes", "no_changes"] },
    files: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["path", "content"],
        properties: {
          path: { type: "STRING" },
          content: { type: "STRING" },
        },
      },
    },
    notes: { type: "ARRAY", items: { type: "STRING" } },
    no_change_evidence: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["criterion", "rationale", "files"],
        properties: {
          criterion: { type: "STRING" },
          rationale: { type: "STRING" },
          files: { type: "ARRAY", items: { type: "STRING" } },
        },
      },
    },
  },
});

export const SPECIALIST_RESPONSE_SCHEMA = Object.freeze({
  type: "OBJECT",
  required: ["findings", "constraints", "recommendations"],
  properties: {
    findings: { type: "ARRAY", items: { type: "STRING" } },
    constraints: { type: "ARRAY", items: { type: "STRING" } },
    recommendations: { type: "ARRAY", items: { type: "STRING" } },
  },
});

export const QA_RESPONSE_SCHEMA = Object.freeze({
  type: "OBJECT",
  required: ["approved", "findings", "untested_criteria"],
  properties: {
    approved: { type: "BOOLEAN" },
    findings: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["criterion", "severity", "evidence", "recommendation"],
        properties: {
          criterion: { type: "STRING" },
          severity: { type: "STRING", enum: ["critical", "high", "medium", "low"] },
          evidence: { type: "STRING" },
          recommendation: { type: "STRING" },
        },
      },
    },
    untested_criteria: { type: "ARRAY", items: { type: "STRING" } },
  },
});

export const SECURITY_RESPONSE_SCHEMA = Object.freeze({
  type: "OBJECT",
  required: ["approved", "gate", "findings"],
  properties: {
    approved: { type: "BOOLEAN" },
    gate: { type: "STRING", enum: ["PASS", "BLOCK"] },
    findings: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["severity", "file", "line", "vulnerability", "evidence", "remediation"],
        properties: {
          severity: { type: "STRING", enum: ["critical", "high", "medium", "low", "info"] },
          file: { type: "STRING" },
          line: { type: "INTEGER", nullable: true },
          vulnerability: { type: "STRING" },
          evidence: { type: "STRING" },
          remediation: { type: "STRING" },
        },
      },
    },
  },
});

const SEVERITIES = Object.freeze(["critical", "high", "medium", "low"]);
const SECURITY_SEVERITIES = Object.freeze(["critical", "high", "medium", "low", "info"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function stringArray(value, { min = 0, max = 20 } = {}) {
  return Array.isArray(value) &&
    value.length >= min &&
    value.length <= max &&
    value.every((item) => typeof item === "string" && item.trim().length > 0);
}

function validateChief(value) {
  if (!hasExactKeys(value, ["summary", "plan", "acceptance_criteria", "risks", "specialists", "proposal_decisions"])) {
    throw new Error("Chief output must contain exactly summary, plan, acceptance_criteria, risks, specialists and proposal_decisions.");
  }
  if (typeof value.summary !== "string" || !value.summary.trim()) {
    throw new Error("Chief output.summary must be a non-empty string.");
  }
  if (!stringArray(value.plan, { min: 1, max: 12 })) {
    throw new Error("Chief output.plan must contain 1-12 non-empty strings.");
  }
  if (!stringArray(value.acceptance_criteria, { min: 1, max: 12 })) {
    throw new Error("Chief output.acceptance_criteria must contain 1-12 non-empty strings.");
  }
  if (!stringArray(value.risks, { max: 12 })) {
    throw new Error("Chief output.risks must contain at most 12 non-empty strings.");
  }
  if (!Array.isArray(value.specialists) ||
      !value.specialists.every((item) => ON_DEMAND_SPECIALISTS.includes(item))) {
    throw new Error("Chief output.specialists must contain only supported on-demand specialist IDs.");
  }
  if (new Set(value.specialists).size !== value.specialists.length) {
    throw new Error("Chief output.specialists must not contain duplicates.");
  }
  if (!Array.isArray(value.proposal_decisions)) {
    throw new Error("Chief output.proposal_decisions must be an array.");
  }
  return value;
}

function validateDeveloper(value) {
  if (!isRecord(value) || !["changes", "no_changes"].includes(value.outcome) ||
      !Array.isArray(value.files) || !stringArray(value.notes, { max: 20 }) ||
      !Array.isArray(value.no_change_evidence)) {
    throw new Error("Developer output must declare changes or no_changes, files, notes and no_change_evidence.");
  }
  if (value.outcome === "changes") {
    if (!hasExactKeys(value, ["outcome", "files", "notes", "no_change_evidence"]) ||
        value.files.length < 1 || value.files.length > 5 || value.no_change_evidence.length !== 0) {
      throw new Error("Developer changes output must contain 1-5 files and an empty no_change_evidence array.");
    }
    for (const file of value.files) {
      if (!hasExactKeys(file, ["path", "content"]) || typeof file.path !== "string" ||
          !file.path.trim() || typeof file.content !== "string") {
        throw new Error("Developer output contains an invalid file entry.");
      }
    }
    return value;
  }
  if (!hasExactKeys(value, ["outcome", "files", "notes", "no_change_evidence"]) ||
      value.files.length !== 0 || value.no_change_evidence.length < 1 || value.no_change_evidence.length > 12) {
    throw new Error("Developer no_changes output must contain no files and 1-12 evidence entries.");
  }
  const criteria = new Set();
  for (const entry of value.no_change_evidence) {
    if (!hasExactKeys(entry, ["criterion", "rationale", "files"]) ||
        typeof entry.criterion !== "string" || !entry.criterion.trim() ||
        typeof entry.rationale !== "string" || !entry.rationale.trim() ||
        !stringArray(entry.files, { min: 1, max: 5 }) || criteria.has(entry.criterion.trim())) {
      throw new Error("Developer no_changes output contains invalid or duplicate criterion evidence.");
    }
    criteria.add(entry.criterion.trim());
  }
  return value;
}

function validateQa(value) {
  if (!hasExactKeys(value, ["approved", "findings", "untested_criteria"]) ||
      typeof value.approved !== "boolean" ||
      !Array.isArray(value.findings) ||
      !stringArray(value.untested_criteria, { max: 30 })) {
    throw new Error("Independent QA review output failed its strict JSON contract.");
  }
  for (const finding of value.findings) {
    if (!hasExactKeys(finding, ["criterion", "severity", "evidence", "recommendation"]) ||
        typeof finding.criterion !== "string" || !finding.criterion.trim() ||
        !SEVERITIES.includes(finding.severity) ||
        typeof finding.evidence !== "string" || !finding.evidence.trim() ||
        typeof finding.recommendation !== "string" || !finding.recommendation.trim()) {
      throw new Error("Independent QA review contains an invalid finding.");
    }
  }
  if (value.untested_criteria.length > 0 && value.approved) {
    throw new Error("QA cannot approve a patch while acceptance criteria remain untested.");
  }
  const blockingFinding = value.findings.some((finding) =>
    finding.severity === "critical" || finding.severity === "high"
  );
  if (blockingFinding && value.approved) {
    throw new Error("QA cannot approve a patch with CRITICAL or HIGH findings.");
  }
  return value;
}

function validateSecurity(value) {
  if (!hasExactKeys(value, ["approved", "gate", "findings"]) ||
      typeof value.approved !== "boolean" ||
      !["PASS", "BLOCK"].includes(value.gate) ||
      !Array.isArray(value.findings)) {
    throw new Error("Independent Security review output failed its strict JSON contract.");
  }
  for (const finding of value.findings) {
    if (!hasExactKeys(finding, ["severity", "file", "line", "vulnerability", "evidence", "remediation"]) ||
        !SECURITY_SEVERITIES.includes(finding.severity) ||
        typeof finding.file !== "string" || !finding.file.trim() ||
        !(finding.line === null || (Number.isSafeInteger(finding.line) && finding.line > 0)) ||
        typeof finding.vulnerability !== "string" || !finding.vulnerability.trim() ||
        typeof finding.evidence !== "string" || !finding.evidence.trim() ||
        typeof finding.remediation !== "string" || !finding.remediation.trim()) {
      throw new Error("Independent Security review contains an invalid finding.");
    }
  }
  const blockingFinding = value.findings.some((finding) =>
    finding.severity === "critical" || finding.severity === "high"
  );
  if (blockingFinding && (value.approved || value.gate !== "BLOCK")) {
    throw new Error("Security cannot approve a patch with CRITICAL or HIGH findings.");
  }
  if (value.approved !== (value.gate === "PASS")) {
    throw new Error("Security approval and gate verdict must agree.");
  }
  return value;
}

function validateSpecialist(value) {
  if (!hasExactKeys(value, ["findings", "constraints", "recommendations"]) ||
      !stringArray(value.findings, { max: 20 }) ||
      !stringArray(value.constraints, { max: 20 }) ||
      !stringArray(value.recommendations, { max: 20 })) {
    throw new Error("Specialist output must contain findings, constraints and recommendations arrays.");
  }
  return value;
}

export function validateAgentOutput(role, value) {
  switch (role) {
    case "chief": return validateChief(value);
    case "developer": return validateDeveloper(value);
    case "qa": return validateQa(value);
    case "security": return validateSecurity(value);
    case "research":
    case "product_design":
    case "database":
    case "devops":
    case "performance":
      return validateSpecialist(value);
    default:
      throw new Error("Unknown Agent output contract: " + String(role));
  }
}

export function selectOnDemandSpecialists({
  task = "",
  requested = [],
  changedFiles = [],
} = {}) {
  if (typeof task !== "string" || !Array.isArray(requested) || !Array.isArray(changedFiles) ||
      requested.some((item) => typeof item !== "string") ||
      changedFiles.some((item) => typeof item !== "string")) {
    throw new Error("Specialist routing inputs have an invalid shape.");
  }
  const invalid = requested.filter((item) => !ON_DEMAND_SPECIALISTS.includes(item));
  if (invalid.length) throw new Error("Unknown requested specialist: " + invalid.join(", "));
  const text = [task, ...changedFiles].join("\n").toLowerCase();
  // Chief suggestions are advisory only. Deterministic task/path signals decide
  // whether a specialist is actually needed, preventing unnecessary model calls.
  const selected = new Set();
  if (/\b(current|latest|official|documentation|docs|api|model|version|dependency|osv|research|compare)\b/.test(text)) {
    selected.add("research");
  }
  if (/\b(ui|ux|design|layout|visual|accessibility|mobile|user flow|new feature|product idea|creator experience)\b/.test(text)) {
    selected.add("product_design");
  }
  if (/\b(database|supabase|postgres|postgresql|sql|rls|row level security|migration|schema)\b/.test(text) ||
      changedFiles.some((file) => /\.(?:sql|prisma)$/.test(file) || /(^|\/)(?:migrations|supabase)\//i.test(file))) {
    selected.add("database");
  }
  if (/\b(devops|cloudflare|worker|wrangler|deployment|deploy|github actions|workflow|ci\/cd|pipeline)\b/.test(text) ||
      changedFiles.some((file) => file.startsWith(".github/workflows/") || /wrangler\.(?:toml|jsonc?)$/.test(file))) {
    selected.add("devops");
  }
  if (/\b(performance|latency|throughput|memory|bundle size|optimization|fps|frame rate)\b/.test(text)) {
    selected.add("performance");
  }
  return ON_DEMAND_SPECIALISTS.filter((role) => selected.has(role));
}

export function requiresOwnerApproval({ task = "", changedFiles = [], specialists = [] } = {}) {
  if (typeof task !== "string" || !Array.isArray(changedFiles) ||
      changedFiles.some((file) => typeof file !== "string")) {
    throw new Error("Owner approval classification inputs have an invalid shape.");
  }

  // Specialist routing is advisory. Approval depends on an execution-risk action
  // or a concrete protected file path, never on the presence of a reviewer.
  void specialists;
  const text = task.toLowerCase();
  const sensitiveExecution = [
    /\b(?:apply|execute|run)\b.{0,100}\b(?:migration|rls|row level security|schema)\b/,
    /\b(?:create|alter|modify|change|update)\b.{0,100}\b(?:schema|rls|row level security|authentication|authorization|auth flow|secret|credential|workflow permissions|workflow security|security policy)\b/,
    /\b(?:deploy|rollback)\b.{0,100}\b(?:production|prod|worker|cloudflare|deployment)\b/,
    /\b(?:rotate|revoke|delete|remove)\b.{0,100}\b(?:secrets?|credentials?|tokens?|api keys?)\b/,
  ].some((pattern) => pattern.test(text));

  const protectedPath = changedFiles.some((file) =>
    /(^|\/)(?:migrations|supabase)\//i.test(file) ||
    file.startsWith(".github/workflows/") ||
    /(^|\/)(?:auth|session|secrets?|credentials?)(?:\/|\.|$)/i.test(file) ||
    /(^|\/)wrangler\.(?:toml|jsonc?)$/i.test(file)
  );

  return sensitiveExecution || protectedPath;
}


export function createQaReviewEvidence({ qa, patchSha256, baseSha, runId, runAttempt } = {}) {
  validateAgentOutput("qa", qa);
  if (typeof patchSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(patchSha256)) {
    throw new Error("QA evidence requires an exact SHA-256 patch identity.");
  }
  if (typeof baseSha !== "string" || !/^[a-f0-9]{40}$/i.test(baseSha)) {
    throw new Error("QA evidence requires an exact 40-character base commit SHA.");
  }
  if (!/^\d+$/.test(String(runId || ""))) {
    throw new Error("QA evidence requires the exact numeric workflow run ID.");
  }
  if (!Number.isSafeInteger(runAttempt) || runAttempt < 1) {
    throw new Error("QA evidence requires a positive workflow run attempt.");
  }
  const blockers = [];
  if (qa.approved !== true) blockers.push("Independent QA review did not approve the patch.");
  if (qa.untested_criteria.length > 0) {
    blockers.push("Acceptance criteria remain untested: " + qa.untested_criteria.join("; "));
  }
  return {
    schema_version: 1,
    base_sha: baseSha,
    run_id: String(runId),
    run_attempt: runAttempt,
    patch_sha256: patchSha256,
    reviewers: { qa },
    review_gate: { passed: blockers.length === 0, blockers },
  };
}

export async function runIndependentReviewTracks({ runQa, runSecurity } = {}) {
  if (typeof runQa !== "function" || typeof runSecurity !== "function") {
    throw new Error("Independent review tracks require QA and Security callbacks.");
  }

  const [qa, security] = await Promise.all([
    Promise.resolve().then(runQa),
    Promise.resolve().then(runSecurity),
  ]);

  validateAgentOutput("qa", qa);
  validateAgentOutput("security", security);

  const gate = evaluateIndependentReview({ qa, security });
  return { qa, security, ...gate };
}

export function evaluateIndependentReview({ qa, security } = {}) {
  const blockers = [];
  if (!qa || qa.approved !== true) blockers.push("Independent QA review did not approve the patch.");
  if (qa && Array.isArray(qa.untested_criteria) && qa.untested_criteria.length) {
    blockers.push("Acceptance criteria remain untested: " + qa.untested_criteria.join("; "));
  }
  if (!security || security.approved !== true || security.gate !== "PASS") {
    blockers.push("Independent Security review did not pass.");
  }
  if (security && Array.isArray(security.findings)) {
    for (const finding of security.findings) {
      if (finding?.severity === "critical" || finding?.severity === "high") {
        blockers.push("Blocking " + String(finding.severity).toUpperCase() + " security finding: " + String(finding.vulnerability || finding.file));
      }
    }
  }
  return { passed: blockers.length === 0, blockers };
}


export function resolvePostGenerationAction({ mode = "build", outcome = "changes" } = {}) {
  if (mode === "qa") return "qa_review";
  if (outcome === "no_changes") return "no_changes";
  return "write_files";
}
