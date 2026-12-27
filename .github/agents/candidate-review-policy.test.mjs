import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildCandidateSecurityVerdict,
  parseCandidateReviewRequest,
  validateCandidateReview,
} from "./candidate-review-policy.mjs";

const owner = "octocat";
const repository = "octocat/game";
const issue = { number: 503, title: "Voice Over regression task", state: "open", user: { login: owner } };
const sourceRun = {
  id: 12345,
  repository: { full_name: repository },
  path: ".github/workflows/ai-agent-team.yml",
  head_branch: "main",
  head_sha: "a".repeat(40),
  actor: { login: owner },
  status: "completed",
  event: "issues",
  display_title: "Voice Over regression task",
  conclusion: "failure",
};
const pmJob = { name: "PM Agent - Issue analysis and plan", conclusion: "success" };
const plan = {
  continue: true,
  goal: "Verify the Voice Over style is metadata only.",
  acceptance_criteria: ["The exact script is preserved in the TTS payload."],
  files_to_change: [
    "src/routes/voiceover.tsx",
    "src/routes/api.voiceover.ts",
    "src/routes/voiceover.test.tsx",
    "src/routes/api.voiceover.test.ts",
  ],
};
const validInput = () => ({
  actor: owner,
  repositoryOwner: owner,
  repository,
  issueNumber: 503,
  issue,
  sourceRunId: 12345,
  sourceRun,
  pmJob,
  plan,
  candidateBranch: "test/voiceover-regression",
  expectedHeadSha: "b".repeat(40),
  actualHeadSha: "b".repeat(40),
  changedFiles: ["src/routes/voiceover.test.tsx", "src/routes/api.voiceover.test.ts"],
});

test("accepts a verified owner candidate even when the source run's DEV workflow failed", () => {
  const result = validateCandidateReview(validInput());
  assert.equal(result.valid, true);
  assert.deepEqual(result.changed_files, validInput().changedFiles);
  assert.equal(result.base_sha, "a".repeat(40));
});

test("rejects non-owner dispatches", () => {
  const result = validateCandidateReview({ ...validInput(), actor: "contributor" });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issueText) => issueText.includes("Only the repository owner")));
});

test("rejects unsafe Git branch names", () => {
  for (const candidateBranch of ["../main", "refs/heads/main", "bad branch", "x..y", "-main"]) {
    const result = validateCandidateReview({ ...validInput(), candidateBranch });
    assert.equal(result.valid, false, candidateBranch);
  }
});

test("rejects a candidate whose branch moved after owner approval", () => {
  const result = validateCandidateReview({ ...validInput(), actualHeadSha: "c".repeat(40) });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issueText) => issueText.includes("expected commit SHA")));
});

test("rejects a source run from another repository or workflow", () => {
  const result = validateCandidateReview({
    ...validInput(),
    sourceRun: { ...sourceRun, repository: { full_name: "attacker/other" } },
  });
  assert.equal(result.valid, false);
});

test("rejects source runs without a successful PM plan job", () => {
  const result = validateCandidateReview({ ...validInput(), pmJob: { ...pmJob, conclusion: "failure" } });
  assert.equal(result.valid, false);
});

test("rejects closed issues, pull requests, and issues not authored by the owner", () => {
  for (const badIssue of [
    { ...issue, state: "closed" },
    { ...issue, pull_request: { url: "https://example.invalid" } },
    { ...issue, user: { login: "someone-else" } },
  ]) {
    const result = validateCandidateReview({ ...validInput(), issue: badIssue });
    assert.equal(result.valid, false);
  }
});

test("rejects PM plans that include protected or non-source paths", () => {
  const result = validateCandidateReview({
    ...validInput(),
    plan: { continue: true, files_to_change: ["src/integrations/supabase/client.ts"] },
    changedFiles: ["src/integrations/supabase/client.ts"],
  });
  assert.equal(result.valid, false);
});

test("accepts approved docs and Agent-owned paths for general repository tasks", () => {
  const paths = ["docs/agent-team.md", ".github/agents/agent-file-policy.test.mjs"];
  const result = validateCandidateReview({
    ...validInput(),
    plan: {
      continue: true,
      goal: "Expand Agent Team documentation and policy tests.",
      acceptance_criteria: ["The specialist and file policies are covered by tests."],
      files_to_change: paths,
    },
    changedFiles: paths,
  });
  assert.equal(result.valid, true, result.issues.join("; "));
});

test("rejects candidate changes outside the exact PM file allowlist", () => {
  const result = validateCandidateReview({
    ...validInput(),
    changedFiles: ["src/routes/voiceover.test.tsx", ".github/workflows/ci.yml"],
  });
  assert.equal(result.valid, false);
});

test("rejects empty or duplicate candidate diffs", () => {
  for (const changedFiles of [[], ["src/routes/voiceover.test.tsx", "src/routes/voiceover.test.tsx"]]) {
    const result = validateCandidateReview({ ...validInput(), changedFiles });
    assert.equal(result.valid, false);
  }
});

test("security verdict is tied to the exact candidate SHA and fails closed", () => {
  const validation = validateCandidateReview(validInput());
  const safe = buildCandidateSecurityVerdict({
    validation,
    scan: { gate: "PASS", findings: [] },
  });
  assert.equal(safe.is_safe, true);
  assert.equal(safe.commit_sha, "b".repeat(40));
  const blocked = buildCandidateSecurityVerdict({
    validation,
    scan: { gate: "BLOCK", findings: [{ severity: "critical" }] },
  });
  assert.equal(blocked.is_safe, false);
  const invalid = buildCandidateSecurityVerdict({
    validation: { ...validation, valid: false, issues: ["missing evidence"] },
    scan: { gate: "PASS", findings: [] },
  });
  assert.equal(invalid.is_safe, false);
});

test("rejects malformed policy input", () => {
  assert.throws(() => validateCandidateReview(null), /must be an object/);
  assert.throws(() => buildCandidateSecurityVerdict({ validation: {}, scan: {} }), /requires validated candidate metadata/);
});

test("candidate review workflow is owner-only and runs QA and Security without provider credentials", async () => {
  const workflow = await readFile(new URL("../workflows/agent-candidate-review.yml", import.meta.url), "utf8");
  assert.match(workflow, /^on:\n  issues:\n    types: \[opened\]\n  workflow_dispatch:/m);
  assert.match(workflow, /github\.actor == github\.repository_owner/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /startsWith\(github\.event\.issue\.title, 'agent-candidate-review-'\)/);
  assert.match(workflow, /parseCandidateReviewRequest/);
  for (const input of ["issue_number", "candidate_branch", "expected_head_sha", "source_run_id"]) {
    assert.match(workflow, new RegExp("^      " + input + ":", "m"));
  }
  assert.match(workflow, /actions\/download-artifact@[0-9a-f]{40}/);
  assert.match(workflow, /name: agent-plan/);
  assert.match(workflow, /git merge-base --is-ancestor/);
  assert.match(workflow, /needs: prepare/);
  assert.match(workflow, /name: Independent QA - full Vitest suite/);
  assert.match(workflow, /name: Independent Security - deterministic scan/);
  assert.match(workflow, /scanAddedLines/);
  const qaStart = workflow.indexOf("\n  qa:");
  const securityStart = workflow.indexOf("\n  security:", qaStart);
  const reportStart = workflow.indexOf("\n  report:", securityStart);
  const qa = workflow.slice(qaStart, securityStart);
  const security = workflow.slice(securityStart, reportStart);
  assert.match(qa, /ref: \$\{\{ needs\.prepare\.outputs\.commit_sha \}\}/);
  assert.match(security, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(security, /EXPECTED_CANDIDATE_SHA/);
  assert.match(security, /candidate\.candidate_sha !== expectedCandidateSha/);
  assert.doesNotMatch(security, /ref:\s*\$\{\{\s*needs\.prepare\.outputs\.commit_sha\s*\}\}/);
  assert.doesNotMatch(workflow, /GEMINI_API_KEY|GROQ_API_KEY|wrangler deploy|gh pr merge|gh pr create/);
  const report = workflow.slice(reportStart);
  assert.ok(report.includes('body="$(cat <<EOF'));
  assert.equal(report.includes("Candidate commit: " + String.fromCharCode(96) + "$CANDIDATE_SHA" + String.fromCharCode(96)), false);
});

test("candidate security verdict cannot be manufactured from a failed provenance check", () => {
  const invalid = validateCandidateReview({ ...validInput(), actor: "untrusted" });
  const verdict = buildCandidateSecurityVerdict({
    validation: invalid,
    scan: { gate: "PASS", findings: [] },
  });
  assert.equal(verdict.is_safe, false);
  assert.equal(verdict.verdict, "BLOCK");
  assert.equal(verdict.commit_sha, "b".repeat(40));
});

test("rejects a successful PM artifact from a different task Issue", () => {
  const result = validateCandidateReview({
    ...validInput(),
    sourceRun: { ...sourceRun, display_title: "Different task title" },
  });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issueText) => issueText.includes("source run") || issueText.includes("Source run")));
});

test("rejects a source run that was not triggered by the task Issue", () => {
  const result = validateCandidateReview({
    ...validInput(),
    sourceRun: { ...sourceRun, event: "workflow_dispatch" },
  });
  assert.equal(result.valid, false);
});

test("rejects a PM plan without a bounded goal and acceptance criteria", () => {
  const result = validateCandidateReview({
    ...validInput(),
    plan: { continue: true, files_to_change: ["src/routes/voiceover.test.tsx"] },
    changedFiles: ["src/routes/voiceover.test.tsx"],
  });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issueText) => issueText.includes("PM plan")));
});

test("parses an owner-created issue as a candidate review dispatch without a manual workflow click", () => {
  const result = parseCandidateReviewRequest({
    actor: owner,
    repositoryOwner: owner,
    requestIssue: {
      state: "open",
      title: "agent-candidate-review-503-20261218",
      user: { login: owner },
      body: [
        "TASK_ISSUE_NUMBER=503",
        "CANDIDATE_BRANCH=test/voiceover-regression",
        "EXPECTED_HEAD_SHA=" + "b".repeat(40),
        "SOURCE_RUN_ID=12345",
      ].join("\n"),
    },
  });
  assert.deepEqual(result, {
    issueNumber: 503,
    candidateBranch: "test/voiceover-regression",
    expectedHeadSha: "b".repeat(40),
    sourceRunId: 12345,
  });
});

test("rejects non-owner, closed, wrong-prefix and pull-request candidate review requests", () => {
  const base = {
    state: "open",
    title: "agent-candidate-review-503",
    user: { login: owner },
    body: "TASK_ISSUE_NUMBER=503\nCANDIDATE_BRANCH=test/voiceover-regression\nEXPECTED_HEAD_SHA=" + "b".repeat(40) + "\nSOURCE_RUN_ID=12345",
  };
  for (const requestIssue of [
    { ...base, state: "closed" },
    { ...base, pull_request: { url: "https://example.invalid" } },
    { ...base, title: "unrelated-task" },
    { ...base, user: { login: "someone-else" } },
  ]) {
    assert.throws(() => parseCandidateReviewRequest({
      actor: owner,
      repositoryOwner: owner,
      requestIssue,
    }), /Candidate review requests must be open owner-created Issues/);
  }
  assert.throws(() => parseCandidateReviewRequest({
    actor: "untrusted",
    repositoryOwner: owner,
    requestIssue: base,
  }), /Candidate review requests must be open owner-created Issues/);
});

test("rejects missing, duplicate and malformed candidate review request fields", () => {
  const base = {
    state: "open",
    title: "agent-candidate-review-503",
    user: { login: owner },
  };
  assert.throws(() => parseCandidateReviewRequest({
    actor: owner,
    repositoryOwner: owner,
    requestIssue: { ...base, body: "TASK_ISSUE_NUMBER=503" },
  }), /missing CANDIDATE_BRANCH/);
  assert.throws(() => parseCandidateReviewRequest({
    actor: owner,
    repositoryOwner: owner,
    requestIssue: {
      ...base,
      body: [
        "TASK_ISSUE_NUMBER=503",
        "CANDIDATE_BRANCH=test/voiceover-regression",
        "EXPECTED_HEAD_SHA=" + "b".repeat(40),
        "SOURCE_RUN_ID=12345",
        "SOURCE_RUN_ID=67890",
      ].join("\n"),
    },
  }), /duplicate SOURCE_RUN_ID/);
  assert.throws(() => parseCandidateReviewRequest({
    actor: owner,
    repositoryOwner: owner,
    requestIssue: {
      ...base,
      body: [
        "TASK_ISSUE_NUMBER=503",
        "CANDIDATE_BRANCH=refs/heads/main",
        "EXPECTED_HEAD_SHA=invalid",
        "SOURCE_RUN_ID=12345",
      ].join("\n"),
    },
  }), /invalid task, branch, SHA or source-run/);
});
