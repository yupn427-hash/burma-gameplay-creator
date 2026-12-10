import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseNoOpEvidenceComment, validateNoOpEvidence, verifyNoOpEvidenceFiles } from "./no-op-evidence.mjs";
function fixture() {
  return {
    schema_version: 1, outcome: "no_changes", task_id: "sample-task", issue_number: 42,
    task_attempt: 1, base_sha: "a".repeat(40), run_id: 123, run_attempt: 1,
    acceptance_criteria: ["The existing implementation satisfies the task."],
    no_change_evidence: [{ criterion: "The existing implementation satisfies the task.", rationale: "Source and regression test already exist.", files: [{ path: "src/lib/example.ts", sha256: "b".repeat(64) }] }],
    security_scan: { schema_version: 1, gate: "PASS", findings: [] },
    reviewers: { qa: { approved: true, findings: [], untested_criteria: [] }, security: { approved: true, gate: "PASS", findings: [] } },
    review_gate: { passed: true, blockers: [] }, validation: null,
  };
}
const validated = () => ({ job_name: "Validate no-op completion (secret-isolated)", conclusion: "success", tests: { build: "success", typecheck: "success", lint: "success", app_tests: "success", agent_tests: "success", security_scan: "success" } });
test("accepts generated no-op evidence with complete criterion and source-hash coverage", () => assert.doesNotThrow(() => validateNoOpEvidence(fixture())));
test("rejects missing criterion coverage and malformed source hashes", () => {
  const missing = fixture(); missing.no_change_evidence = [];
  assert.throws(() => validateNoOpEvidence(missing), /map every acceptance criterion/);
  const bad = fixture(); bad.no_change_evidence[0].files[0].sha256 = "bad";
  assert.throws(() => validateNoOpEvidence(bad), /file hash entry/);
});
test("requires independent approvals and a passing deterministic scan", () => {
  const qa = fixture(); qa.reviewers.qa.approved = false;
  assert.throws(() => validateNoOpEvidence(qa), /QA and Security approval/);
  const scan = fixture(); scan.security_scan.gate = "BLOCK";
  assert.throws(() => validateNoOpEvidence(scan), /deterministic security scan/);
});
test("requires successful build, typecheck, lint, app, agent and security validation", () => {
  const evidence = fixture(); evidence.validation = validated();
  assert.doesNotThrow(() => validateNoOpEvidence(evidence, { requireValidation: true }));
  evidence.validation.tests.agent_tests = "failure";
  assert.throws(() => validateNoOpEvidence(evidence, { requireValidation: true }), /successful deterministic validation/);
});
test("accepts only a single canonical marker at the beginning of the comment", () => {
  const evidence = fixture(); evidence.validation = validated();
  const encoded = Buffer.from(JSON.stringify(evidence)).toString("base64");
  assert.equal(parseNoOpEvidenceComment({ body: "<!-- agent-task-noop-v1:" + encoded + " -->\nVerified." }).success, true);
  assert.equal(parseNoOpEvidenceComment({ body: "prefix <!-- agent-task-noop-v1:" + encoded + " -->" }).success, false);
  assert.equal(parseNoOpEvidenceComment({ body: "<!-- agent-task-noop-v1:" + encoded + " -->\n<!-- agent-task-noop-v1:" + encoded + " -->" }).success, false);
});


test("accepts App Issue no-op evidence with validated runtime and Agent response records", () => {
  const evidence = fixture();
  evidence.schema_version = 2;
  evidence.task_id = "app-issue-42";
  evidence.runtime_evidence = {
    schema_version: 1,
    task_mode: "app_issue",
    task_id: "app-issue-42",
    issue_number: 42,
    queue_snapshot_present: false,
    task_context_resolved: true,
    event_name: "issues",
    workflow_name: "App Agent Task Dispatcher",
    agent_responses: [
      { agent: "chief", provider: "gemini", http_status: 200, finish_reason: "STOP", response_chars: 120 },
      { agent: "developer", provider: "gemini", http_status: 200, finish_reason: "STOP", response_chars: 240 },
    ],
  };
  assert.doesNotThrow(() => validateNoOpEvidence(evidence));
});

test("rejects App Issue runtime evidence with mismatched Task ID or Queue Snapshot", () => {
  const evidence = fixture();
  evidence.schema_version = 2;
  evidence.task_id = "app-issue-42";
  evidence.runtime_evidence = {
    schema_version: 1,
    task_mode: "app_issue",
    task_id: "app-issue-41",
    issue_number: 42,
    queue_snapshot_present: false,
    task_context_resolved: true,
    event_name: "issues",
    workflow_name: "App Agent Task Dispatcher",
    agent_responses: [
      { agent: "chief", provider: "gemini", http_status: 200, finish_reason: "STOP", response_chars: 120 },
    ],
  };
  assert.throws(() => validateNoOpEvidence(evidence), /No-op runtime evidence is malformed or does not match the task identity|does not match the validated Issue context/);
  evidence.runtime_evidence.task_id = "app-issue-42";
  evidence.runtime_evidence.queue_snapshot_present = true;
  assert.throws(() => validateNoOpEvidence(evidence), /does not match the validated Issue context/);
  evidence.runtime_evidence.queue_snapshot_present = false;
  evidence.runtime_evidence.event_name = "workflow_dispatch";
  assert.throws(() => validateNoOpEvidence(evidence), /does not match the validated Issue context/);
});

test("rejects runtime evidence that records failed or empty Agent responses", () => {
  const evidence = fixture();
  evidence.schema_version = 2;
  evidence.runtime_evidence = {
    schema_version: 1,
    task_mode: "manual",
    task_id: "sample-task",
    issue_number: 42,
    queue_snapshot_present: false,
    task_context_resolved: true,
    event_name: null,
    workflow_name: null,
    agent_responses: [
      { agent: "developer", provider: "gemini", http_status: 503, finish_reason: "unknown", response_chars: 0 },
    ],
  };
  assert.throws(() => validateNoOpEvidence(evidence), /invalid Agent response record/);
});

test("verifies every referenced file hash against the checked-out base and re-runs security scanning", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-noop-evidence-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, "src", "lib"), { recursive: true });
  const source = "export const existing = true;\n";
  await fs.writeFile(path.join(root, "src", "lib", "example.ts"), source);
  const evidence = fixture();
  evidence.no_change_evidence[0].files[0].sha256 = createHash("sha256").update(source, "utf8").digest("hex");
  await assert.doesNotReject(() => verifyNoOpEvidenceFiles(evidence, { root }));
  await fs.writeFile(path.join(root, "src", "lib", "example.ts"), "const unsafe = eval(input);\n");
  await assert.rejects(() => verifyNoOpEvidenceFiles(evidence, { root }), /source hash does not match/);
});

test("blocks no-op evidence whose existing source contains deterministic high-risk patterns", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-noop-security-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, "src", "lib"), { recursive: true });
  const unsafe = "const result = eval(input);\n";
  await fs.writeFile(path.join(root, "src", "lib", "example.ts"), unsafe);
  const evidence = fixture();
  evidence.no_change_evidence[0].files[0].sha256 = createHash("sha256").update(unsafe, "utf8").digest("hex");
  await assert.rejects(() => verifyNoOpEvidenceFiles(evidence, { root }), /security scan blocked/);
});
