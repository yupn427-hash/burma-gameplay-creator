export interface PullRequestMetadata {
  runId: string;
  branch: string;
  testedSha: string;
}

export interface PullRequestData {
  number: number;
  baseRefName: string;
  headRefOid: string;
  isDraft: boolean;
  headRepoFullName: string;
  baseRepoFullName: string;
  files: string[];
  statusChecks: { name: string; conclusion: string }[];
  requiredChecks: string[];
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  reason?: string;
}

export function evaluateAutoMergePolicy(
  metadata: PullRequestMetadata,
  pr: PullRequestData,
  currentRunId: string
): PolicyEvaluationResult {
  if (metadata.runId !== currentRunId) {
    return { allowed: false, reason: "Run ID mismatch" };
  }
  const branchRegex = new RegExp(`^agents/[a-z0-9-]+-${currentRunId}$`);
  if (!branchRegex.test(metadata.branch)) {
    return { allowed: false, reason: "Invalid branch pattern" };
  }
  if (!/^[0-9a-f]{40}$/.test(metadata.testedSha)) {
    return { allowed: false, reason: "Invalid tested SHA format" };
  }

  if (pr.baseRefName !== "main") {
    return { allowed: false, reason: "Target branch must be main" };
  }
  if (pr.isDraft) {
    return { allowed: false, reason: "PR is in draft state" };
  }
  if (pr.headRefOid !== metadata.testedSha) {
    return { allowed: false, reason: "Tested SHA does not match current PR head SHA" };
  }

  if (pr.headRepoFullName !== pr.baseRepoFullName || !pr.headRepoFullName) {
    return { allowed: false, reason: "Cross-repository PR not allowed for auto-merge" };
  }

  if (pr.files.length === 0) {
    return { allowed: false, reason: "No changed files found" };
  }

  for (const reqCheck of pr.requiredChecks) {
    const found = pr.statusChecks.find((c) => c.name === reqCheck);
    if (!found || found.conclusion !== "SUCCESS") {
      return { allowed: false, reason: `Required check '${reqCheck}' is missing or not successful` };
    }
  }

  for (const file of pr.files) {
    if (file.startsWith(".github/workflows/") || file.includes("secrets")) {
      return { allowed: false, reason: `Forbidden file path in PR: ${file}` };
    }
  }

  return { allowed: true };
}
