const SHA_PATTERN = /^[a-f0-9]{40}$/i;
const INVALID_BRANCH_CHARACTERS = new Set(["~", "^", ":", "?", "*", "[", "]", "\\"]);

function validBranchName(value) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 240 &&
    !value.startsWith("-") &&
    !value.startsWith("/") &&
    !value.startsWith("refs/") &&
    !value.endsWith("/") &&
    !value.endsWith(".") &&
    !value.includes("..") &&
    !value.includes("@{") &&
    !Array.from(value).some((character) => INVALID_BRANCH_CHARACTERS.has(character) || /\s/.test(character)) &&
    !value.split("/").some((part) => !part || part.startsWith(".") || part.endsWith(".lock"));
}

function validSourcePath(value) {
  if (typeof value !== "string" || !value.startsWith("src/") || value.includes("\\")) return false;
  const segments = value.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return false;
  if (segments.some((segment) => ["auth", "database", "supabase", "secret", "secrets"].includes(segment.toLowerCase()))) return false;
  if (/routeTree\.gen|\.env|\.(?:pem|key)$/i.test(value)) return false;
  return /\.(?:[cm]?[jt]sx?)$/i.test(value);
}

export function parseCandidateReviewRequest({ actor, repositoryOwner, requestIssue }) {
  const owner = String(repositoryOwner || "").toLowerCase();
  if (!owner || String(actor || "").toLowerCase() !== owner ||
      !requestIssue || requestIssue.state !== "open" || requestIssue.pull_request ||
      String(requestIssue.user?.login || "").toLowerCase() !== owner ||
      !String(requestIssue.title || "").startsWith("agent-candidate-review-")) {
    throw new Error("Candidate review requests must be open owner-created Issues with the approved title prefix.");
  }

  const requiredKeys = ["TASK_ISSUE_NUMBER", "CANDIDATE_BRANCH", "EXPECTED_HEAD_SHA", "SOURCE_RUN_ID"];
  const values = new Map();
  for (const line of String(requestIssue.body || "").split(/\\r?\\n/)) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (!match || !requiredKeys.includes(match[1])) continue;
    if (values.has(match[1])) throw new Error("Candidate review request contains a duplicate " + match[1] + " field.");
    values.set(match[1], match[2].trim());
  }
  for (const key of requiredKeys) {
    if (!values.has(key) || !values.get(key)) throw new Error("Candidate review request is missing " + key + ".");
  }

  const issueNumber = Number(values.get("TASK_ISSUE_NUMBER"));
  const sourceRunId = Number(values.get("SOURCE_RUN_ID"));
  const candidateBranch = values.get("CANDIDATE_BRANCH");
  const expectedHeadSha = values.get("EXPECTED_HEAD_SHA");
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1 ||
      !Number.isSafeInteger(sourceRunId) || sourceRunId < 1 ||
      !validBranchName(candidateBranch) ||
      !SHA_PATTERN.test(expectedHeadSha)) {
    throw new Error("Candidate review request contains invalid task, branch, SHA or source-run values.");
  }
  return {
    issueNumber,
    candidateBranch,
    expectedHeadSha: expectedHeadSha.toLowerCase(),
    sourceRunId,
  };
}

export function validateCandidateReview(input) {
  if (!input || typeof input !== "object") throw new Error("Candidate review input must be an object.");
  const issues = [];
  const owner = String(input.repositoryOwner || "").toLowerCase();
  const actor = String(input.actor || "").toLowerCase();
  const repository = String(input.repository || "").toLowerCase();

  if (!owner || actor !== owner) issues.push("Only the repository owner may run candidate review.");
  const repositoryParts = repository.split("/");
  if (repositoryParts.length !== 2 || repositoryParts[0] !== owner || !repositoryParts[1]) {
    issues.push("Candidate review repository does not match the repository owner.");
  }
  if (!validBranchName(input.candidateBranch)) issues.push("Candidate branch name is invalid.");
  if (!SHA_PATTERN.test(String(input.expectedHeadSha || "")) ||
      !SHA_PATTERN.test(String(input.actualHeadSha || "")) ||
      String(input.expectedHeadSha).toLowerCase() !== String(input.actualHeadSha).toLowerCase()) {
    issues.push("Candidate branch HEAD does not match the explicitly approved expected commit SHA.");
  }

  const issue = input.issue;
  if (!issue || Number(issue.number) !== Number(input.issueNumber) ||
      issue.state !== "open" || issue.pull_request ||
      String(issue.user?.login || "").toLowerCase() !== owner) {
    issues.push("Task must be an open, owner-created Issue in this repository, not a pull request.");
  }

  const run = input.sourceRun;
  const runRepository = String(run?.repository?.full_name || run?.head_repository?.full_name || "").toLowerCase();
  if (!run || Number(run.id) !== Number(input.sourceRunId) ||
      runRepository !== repository ||
      run.path !== ".github/workflows/ai-agent-team.yml" ||
      run.head_branch !== "main" ||
      run.event !== "issues" ||
      run.display_title !== issue?.title ||
      !SHA_PATTERN.test(String(run.head_sha || "")) ||
      String(run.actor?.login || "").toLowerCase() !== owner ||
      run.status !== "completed") {
    issues.push("Source run must be a completed, owner-started AI Agent Team run on main in this repository.");
  }

  const pmJob = input.pmJob;
  if (!pmJob || pmJob.conclusion !== "success" ||
      !String(pmJob.name || "").includes("PM Agent")) {
    issues.push("The source run must contain a successful PM planning job.");
  }

  const plan = input.plan;
  const allowed = plan?.files_to_change;
  const acceptanceCriteria = plan?.acceptance_criteria;
  if (!plan || plan.continue !== true || typeof plan.goal !== "string" || !plan.goal.trim() ||
      !Array.isArray(acceptanceCriteria) || acceptanceCriteria.length < 1 || acceptanceCriteria.length > 20 ||
      acceptanceCriteria.some((item) => typeof item !== "string" || !item.trim()) || !Array.isArray(allowed) ||
      allowed.length < 1 || allowed.length > 5 ||
      new Set(allowed).size !== allowed.length ||
      allowed.some((path) => !validSourcePath(path))) {
    issues.push("Source PM plan is missing or contains an invalid/protected file allowlist.");
  }

  const changed = input.changedFiles;
  if (!Array.isArray(changed) || changed.length < 1 ||
      changed.some((path) => typeof path !== "string" || !path.trim()) ||
      new Set(changed).size !== changed.length) {
    issues.push("Candidate diff must contain a non-empty, unique changed-file list.");
  } else if (Array.isArray(allowed) && changed.some((path) => !allowed.includes(path))) {
    issues.push("Candidate diff changes a file outside the source PM allowlist.");
  }

  return {
    valid: issues.length === 0,
    issues,
    repository,
    issue_number: Number(input.issueNumber),
    source_run_id: Number(input.sourceRunId),
    candidate_branch: String(input.candidateBranch || ""),
    base_sha: String(run?.head_sha || "").toLowerCase(),
    candidate_sha: String(input.actualHeadSha || "").toLowerCase(),
    allowed_files: Array.isArray(allowed) ? [...allowed] : [],
    changed_files: Array.isArray(changed) ? [...changed] : [],
  };
}

export function buildCandidateSecurityVerdict({ validation, scan }) {
  if (!validation || typeof validation.valid !== "boolean" ||
      !scan || !["PASS", "BLOCK"].includes(scan.gate) ||
      !Array.isArray(scan.findings)) {
    throw new Error("Candidate security verdict requires validated candidate metadata and a completed deterministic scan.");
  }
  const isSafe = validation.valid && scan.gate === "PASS";
  return {
    schema_version: 1,
    reviewer: "deterministic-agent-security",
    is_safe: isSafe,
    verdict: isSafe ? "PASS" : "BLOCK",
    repository: validation.repository,
    issue_number: validation.issue_number,
    source_run_id: validation.source_run_id,
    candidate_branch: validation.candidate_branch,
    base_sha: validation.base_sha,
    commit_sha: validation.candidate_sha,
    changed_files: validation.changed_files,
    policy_issues: validation.issues,
    findings: scan.findings,
    limitations: [
      "This automated gate covers the deterministic rules in agent-security-scan.mjs and candidate path/provenance policy.",
      "It is not a substitute for human review, dependency analysis, runtime penetration testing, or a complete security audit.",
    ],
  };
}
