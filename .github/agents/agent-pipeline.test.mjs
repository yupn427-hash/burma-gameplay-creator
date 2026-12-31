import test from "node:test";
import assert from "node:assert/strict";
import {
  CORE_AGENT_ROLES,
  DEVELOPER_RESPONSE_SCHEMA,
  ON_DEMAND_SPECIALISTS,
  QA_RESPONSE_SCHEMA,
  SECURITY_RESPONSE_SCHEMA,
  SPECIALIST_RESPONSE_SCHEMA,
  evaluateIndependentReview,
  requiresOwnerApproval,
  resolvePostGenerationAction,
  selectOnDemandSpecialists,
  validateAgentOutput,
} from "./agent-pipeline.mjs";

test("defines only three core Agent roles and keeps specialists on demand", () => {
  assert.deepEqual(CORE_AGENT_ROLES, ["chief", "developer", "independent_reviewer"]);
  assert.deepEqual(ON_DEMAND_SPECIALISTS, ["research", "product_design", "database", "devops", "performance"]);
});

test("routes only the specialists needed by task scope and changed paths", () => {
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Update the mobile homepage UI and improve accessibility",
    changedFiles: ["src/routes/index.tsx", "src/styles.css"],
  }), ["product_design"]);
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Audit current Supabase RLS policies and latest PostgreSQL guidance",
    changedFiles: ["supabase/migrations/001.sql"],
  }), ["research", "database"]);
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Fix the Cloudflare Worker deployment workflow",
    changedFiles: [".github/workflows/deploy-cloudflare.yml"],
  }), ["devops"]);
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Improve frame rate and reduce memory usage",
  }), ["performance"]);
});

test("rejects unknown specialists and malformed routing inputs", () => {
  assert.throws(() => selectOnDemandSpecialists({ requested: ["release"] }), /Unknown requested specialist/);
  assert.throws(() => selectOnDemandSpecialists({ task: 123 }), /invalid shape/);
});

test("does not run specialists solely because Chief requested them", () => {
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Ensure queue task imports are idempotent",
    requested: ["research", "database"],
  }), []);
  assert.deepEqual(selectOnDemandSpecialists({
    task: "Improve the mobile editor layout",
    requested: ["database"],
  }), ["product_design"]);
});

test("exports Gemini response schemas matching Developer and specialist contracts", () => {
  assert.deepEqual(DEVELOPER_RESPONSE_SCHEMA.required, ["outcome", "files", "notes", "no_change_evidence"]);
  assert.deepEqual(DEVELOPER_RESPONSE_SCHEMA.properties.outcome.enum, ["changes", "no_changes"]);
  assert.deepEqual(Object.keys(DEVELOPER_RESPONSE_SCHEMA.properties), ["outcome", "files", "notes", "no_change_evidence"]);
  assert.deepEqual(SPECIALIST_RESPONSE_SCHEMA.required, ["findings", "constraints", "recommendations"]);
  assert.deepEqual(QA_RESPONSE_SCHEMA.required, ["approved", "findings", "untested_criteria"]);
  assert.deepEqual(SECURITY_RESPONSE_SCHEMA.required, ["approved", "gate", "findings"]);
  assert.deepEqual(SECURITY_RESPONSE_SCHEMA.properties.gate.enum, ["PASS", "BLOCK"]);
});

test("requires owner approval for sensitive execution and protected paths, not specialist routing", () => {
  assert.equal(requiresOwnerApproval({ specialists: ["database"] }), false);
  assert.equal(requiresOwnerApproval({ specialists: ["devops"] }), false);
  assert.equal(requiresOwnerApproval({ task: "Audit current Supabase RLS policies and review deployment workflow" }), false);
  assert.equal(requiresOwnerApproval({ task: "Apply the Supabase RLS policy migration" }), true);
  assert.equal(requiresOwnerApproval({ task: "Change authentication and authorization behavior" }), true);
  assert.equal(requiresOwnerApproval({ task: "Rotate the API credentials" }), true);
  assert.equal(requiresOwnerApproval({ task: "Deploy the Worker to production" }), true);
  assert.equal(requiresOwnerApproval({ task: "Change workflow permissions" }), true);
  assert.equal(requiresOwnerApproval({ changedFiles: [".github/workflows/deploy.yml"] }), true);
  assert.equal(requiresOwnerApproval({ changedFiles: ["supabase/migrations/20261210_policy.sql"] }), true);
  assert.equal(requiresOwnerApproval({ changedFiles: ["src/lib/auth/session.ts"] }), true);
  assert.equal(requiresOwnerApproval({ task: "Update the button label", changedFiles: ["src/components/Button.tsx"] }), false);
  assert.throws(() => requiresOwnerApproval({ changedFiles: [null] }), /invalid shape/);
});

test("validates exact Chief and Developer JSON contracts", () => {
  assert.doesNotThrow(() => validateAgentOutput("chief", {
    summary: "Implement the scoped change.",
    plan: ["Inspect source", "Implement", "Verify"],
    acceptance_criteria: ["The requested behavior works."],
    risks: [],
    specialists: ["product_design"],
    proposal_decisions: [],
  }));
  assert.throws(() => validateAgentOutput("chief", {
    summary: "Plan",
    plan: [],
    acceptance_criteria: [],
    risks: [],
    specialists: ["unknown"],
    proposal_decisions: [],
  }), /Chief output\.plan must contain 1-12 non-empty strings/);
  assert.doesNotThrow(() => validateAgentOutput("developer", {
    outcome: "changes",
    files: [{ path: "src/example.ts", content: "export const value = 1;\n" }],
    notes: [],
    no_change_evidence: [],
  }));
  assert.throws(() => validateAgentOutput("developer", {
    outcome: "changes",
    files: [{ path: "src/example.ts" }],
    notes: [],
    no_change_evidence: [],
  }), /invalid file entry/);
});


test("reports the exact Chief contract field that fails validation", () => {
  const valid = {
    summary: "Implement the scoped change.",
    plan: ["Inspect source", "Implement", "Verify"],
    acceptance_criteria: ["The requested behavior works."],
    risks: [],
    specialists: ["product_design"],
    proposal_decisions: [],
  };
  const cases = [
    [{ summary: "" }, /Chief output\.summary/],
    [{ plan: [] }, /Chief output\.plan/],
    [{ acceptance_criteria: [] }, /Chief output\.acceptance_criteria/],
    [{ risks: [""] }, /Chief output\.risks/],
    [{ specialists: ["unknown"] }, /Chief output\.specialists/],
    [{ specialists: ["research", "research"] }, /Chief output\.specialists must not contain duplicates/],
    [{ proposal_decisions: null }, /Chief output\.proposal_decisions/],
  ];
  for (const [override, expected] of cases) {
    assert.throws(() => validateAgentOutput("chief", { ...valid, ...override }), expected);
  }
});

test("rejects QA approval while any acceptance criterion is untested", () => {
  assert.throws(() => validateAgentOutput("qa", {
    approved: true,
    findings: [],
    untested_criteria: ["Boundary behavior"],
  }), /cannot approve/);
  assert.doesNotThrow(() => validateAgentOutput("qa", {
    approved: false,
    findings: [{
      criterion: "Boundary behavior",
      severity: "high",
      evidence: "No boundary test covers empty input.",
      recommendation: "Add an empty-input test.",
    }],
    untested_criteria: ["Boundary behavior"],
  }));
});

test("QA cannot approve critical or high-severity findings", () => {
  for (const severity of ["critical", "high"]) {
    assert.throws(() => validateAgentOutput("qa", {
      approved: true,
      findings: [{
        criterion: "Input validation",
        severity,
        evidence: "Untrusted input reaches an unsafe sink.",
        recommendation: "Validate and constrain the input.",
      }],
      untested_criteria: [],
    }), /cannot approve.*CRITICAL or HIGH/);
  }
});

test("blocks CRITICAL and HIGH security findings and rejects malformed findings", () => {
  assert.throws(() => validateAgentOutput("security", {
    approved: true,
    gate: "PASS",
    findings: [{
      severity: "high",
      file: "src/server.ts",
      line: 20,
      vulnerability: "Unsafe URL fetch",
      evidence: "Untrusted URL reaches fetch.",
      remediation: "Validate protocol and host.",
    }],
  }), /cannot approve/);
  assert.throws(() => validateAgentOutput("security", {
    approved: true,
    gate: "PASS",
    findings: [{ severity: "medium", file: "src/server.ts" }],
  }), /invalid finding/);
});

test("independent review gate requires both QA and Security approval", () => {
  const qa = { approved: true, findings: [], untested_criteria: [] };
  const security = { approved: true, gate: "PASS", findings: [] };
  assert.deepEqual(evaluateIndependentReview({ qa, security }), { passed: true, blockers: [] });
  assert.equal(evaluateIndependentReview({ qa: { ...qa, approved: false }, security }).passed, false);
  assert.equal(evaluateIndependentReview({ qa, security: { ...security, gate: "BLOCK", approved: false } }).passed, false);
});

test("review gate independently blocks critical and high findings", () => {
  const qa = { approved: true, findings: [], untested_criteria: [] };
  const security = {
    approved: false,
    gate: "BLOCK",
    findings: [{
      severity: "critical",
      file: "src/server.ts",
      line: 1,
      vulnerability: "Hardcoded credential",
      evidence: "Credential literal in changed lines.",
      remediation: "Move credential to a secret store.",
    }],
  };
  const result = evaluateIndependentReview({ qa, security });
  assert.equal(result.passed, false);
  assert.match(result.blockers.join(" "), /CRITICAL/);
});

test("runs QA and Security review tracks concurrently and validates both results", async () => {
  const events = [];
  let releaseQa;
  let releaseSecurity;
  const qaWait = new Promise((resolve) => { releaseQa = resolve; });
  const securityWait = new Promise((resolve) => { releaseSecurity = resolve; });

  const resultPromise = import("./agent-pipeline.mjs").then(({ runIndependentReviewTracks }) =>
    runIndependentReviewTracks({
      runQa: async () => {
        events.push("qa-start");
        await qaWait;
        events.push("qa-end");
        return { approved: true, findings: [], untested_criteria: [] };
      },
      runSecurity: async () => {
        events.push("security-start");
        await securityWait;
        events.push("security-end");
        return { approved: true, gate: "PASS", findings: [] };
      },
    }),
  );

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ["qa-start", "security-start"]);
  releaseQa();
  releaseSecurity();
  const result = await resultPromise;
  assert.equal(result.passed, true);
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(events, ["qa-start", "security-start", "qa-end", "security-end"]);
});

test("independent review runner fails closed when either track returns malformed output", async () => {
  const { runIndependentReviewTracks } = await import("./agent-pipeline.mjs");
  await assert.rejects(
    runIndependentReviewTracks({
      runQa: async () => ({ approved: true, findings: [], untested_criteria: [] }),
      runSecurity: async () => ({ approved: true, findings: [] }),
    }),
    /strict JSON contract/,
  );
});


test("validates no-change evidence as a distinct Developer outcome", () => {
  assert.doesNotThrow(() => validateAgentOutput("developer", {
    outcome: "no_changes",
    files: [],
    notes: ["The requested behavior already exists."],
    no_change_evidence: [{
      criterion: "The requested behavior works.",
      rationale: "The existing implementation and regression test cover this criterion.",
      files: ["src/example.ts", "src/example.test.ts"],
    }],
  }));
  assert.throws(() => validateAgentOutput("developer", {
    outcome: "no_changes", files: [], notes: [], no_change_evidence: [],
  }), /1-12 evidence entries/);
  assert.throws(() => validateAgentOutput("developer", {
    outcome: "changes", files: [], notes: [], no_change_evidence: [],
  }), /1-5 files/);
});


test("binds independent QA approval to exact patch, base SHA and workflow attempt", async () => {
  const { createQaReviewEvidence } = await import("./agent-pipeline.mjs");
  const qa = { approved: true, findings: [], untested_criteria: [] };
  const evidence = createQaReviewEvidence({
    qa, patchSha256: "a".repeat(64), baseSha: "b".repeat(40), runId: "123456", runAttempt: 2,
  });
  assert.equal(evidence.schema_version, 1);
  assert.equal(evidence.patch_sha256, "a".repeat(64));
  assert.equal(evidence.base_sha, "b".repeat(40));
  assert.equal(evidence.run_id, "123456");
  assert.equal(evidence.run_attempt, 2);
  assert.equal(evidence.reviewers.qa.approved, true);
  assert.deepEqual(evidence.review_gate, { passed: true, blockers: [] });
  assert.throws(() => createQaReviewEvidence({
    qa, patchSha256: "bad", baseSha: "b".repeat(40), runId: "123456", runAttempt: 1,
  }), /exact SHA-256/);
  assert.throws(() => createQaReviewEvidence({
    qa, patchSha256: "a".repeat(64), baseSha: "bad", runId: "123456", runAttempt: 1,
  }), /base commit SHA/);
  assert.throws(() => createQaReviewEvidence({
    qa, patchSha256: "a".repeat(64), baseSha: "b".repeat(40), runId: "123456", runAttempt: 0,
  }), /positive workflow run attempt/);
});


test("QA review is a terminal evidence-only outcome and never enters code-file writing", () => {
  assert.equal(resolvePostGenerationAction({ mode: "qa", outcome: "changes" }), "qa_review");
  assert.equal(resolvePostGenerationAction({ mode: "qa", outcome: "no_changes" }), "qa_review");
});

test("Developer and Debugger retain their code-writing and no-op outcomes", () => {
  assert.equal(resolvePostGenerationAction({ mode: "build", outcome: "changes" }), "write_files");
  assert.equal(resolvePostGenerationAction({ mode: "debug", outcome: "changes" }), "write_files");
  assert.equal(resolvePostGenerationAction({ mode: "build", outcome: "no_changes" }), "no_changes");
});
