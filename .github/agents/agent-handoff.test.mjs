import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_HANDOFF_MAX_ATTEMPTS,
  AGENT_HANDOFF_TIMEOUT_MS,
  createAgentHandoff,
  executeAgentHandoff,
  validateAgentHandoff,
} from "./agent-handoff.mjs";

function envelope(overrides = {}) {
  return createAgentHandoff({
    task_id: "task-phase-6",
    run_id: "123456789",
    attempt: 1,
    source_agent: "chief",
    target_agent: "developer",
    ...overrides,
  });
}

test("creates a complete handoff envelope with all required routing metadata", () => {
  const handoff = envelope();
  assert.equal(handoff.schema_version, 1);
  assert.equal(handoff.task_id, "task-phase-6");
  assert.equal(handoff.run_id, "123456789");
  assert.equal(handoff.attempt, 1);
  assert.equal(handoff.source_agent, "chief");
  assert.equal(handoff.target_agent, "developer");
  assert.match(handoff.idempotency_key, /^[a-f0-9]{64}$/);
  assert.equal(validateAgentHandoff(handoff), handoff);
});

test("rejects missing metadata, invalid schema fields and unknown agents", () => {
  assert.throws(() => envelope({ task_id: "" }), /task_id/);
  assert.throws(() => envelope({ run_id: "not-a-run" }), /run_id/);
  assert.throws(() => envelope({ attempt: 0 }), /attempt/);
  assert.throws(() => envelope({ attempt: AGENT_HANDOFF_MAX_ATTEMPTS + 4 }), /attempt/);
  assert.throws(() => envelope({ source_agent: "unknown" }), /unknown/);
  assert.throws(() => validateAgentHandoff({ ...envelope(), unexpected: true }), /strict schema/);
});

test("blocks App Audit direct handoff to Developer or any non-Owner agent", () => {
  assert.throws(() => envelope({ source_agent: "app_audit", target_agent: "developer" }), /report-only/);
  assert.throws(() => envelope({ source_agent: "app_audit", target_agent: "chief" }), /report-only/);
  assert.doesNotThrow(() => envelope({ source_agent: "app_audit", target_agent: "owner" }));
});

test("requires exact repository Owner approval before an App Audit report enters Chief", () => {
  const reportSha = "a".repeat(64);
  const approval = {
    approved: true,
    task_id: "task-phase-6",
    report_sha256: reportSha,
    approved_by: "repo-owner",
    repository_owner: "repo-owner",
    approved_at: "2026-12-08T12:00:00.000Z",
  };
  assert.throws(() => createAgentHandoff({
    task_id: "task-phase-6", run_id: "123456789", attempt: 1,
    source_agent: "owner", target_agent: "chief", audit_report_sha256: reportSha,
    owner_approval: approval, repository_owner: "repo-owner", actor: "maintainer",
  }), /repository Owner/);
  assert.throws(() => createAgentHandoff({
    task_id: "task-phase-6", run_id: "123456789", attempt: 1,
    source_agent: "owner", target_agent: "chief", audit_report_sha256: reportSha,
    owner_approval: { ...approval, report_sha256: "b".repeat(64) },
    repository_owner: "repo-owner", actor: "repo-owner",
  }), /repository Owner/);
  const handoff = createAgentHandoff({
    task_id: "task-phase-6", run_id: "123456789", attempt: 1,
    source_agent: "owner", target_agent: "chief", audit_report_sha256: reportSha,
    owner_approval: approval, repository_owner: "repo-owner", actor: "repo-owner",
  });
  assert.equal(handoff.audit_report_sha256, reportSha);
  assert.equal(handoff.owner_approval.approved, true);
  const forgedApproval = {
    ...handoff,
    owner_approval: { ...handoff.owner_approval, approved_by: "maintainer" },
  };
  assert.throws(() => validateAgentHandoff(forgedApproval), /approval evidence is invalid/);
});

test("uses a deterministic idempotency key and blocks duplicate handoffs", async () => {
  const first = envelope();
  const second = envelope({ run_id: "987654321" });
  assert.equal(first.idempotency_key, second.idempotency_key);
  const registry = new Set();
  let calls = 0;
  const result = await executeAgentHandoff(first, async ({ handoff }) => {
    calls += 1;
    return handoff.target_agent;
  }, { registry });
  assert.equal(result, "developer");
  await assert.rejects(
    executeAgentHandoff(second, async () => { calls += 1; }, { registry }),
    /Duplicate Agent handoff/,
  );
  assert.equal(calls, 1);
});

test("enforces the bounded timeout and aborts the in-flight callback", async () => {
  const registry = new Set();
  let observedAbort = false;
  await assert.rejects(
    executeAgentHandoff(envelope(), ({ signal }) => new Promise((resolve) => {
      signal.addEventListener("abort", () => { observedAbort = true; resolve("aborted"); }, { once: true });
    }), { timeoutMs: 10, registry }),
    /exceeded its 10 ms timeout/,
  );
  assert.equal(observedAbort, true);
  assert.equal(AGENT_HANDOFF_TIMEOUT_MS, 120000);
});

test("rejects unbounded timeout overrides and invalid idempotency registries", async () => {
  await assert.rejects(executeAgentHandoff(envelope(), async () => true, { timeoutMs: AGENT_HANDOFF_TIMEOUT_MS + 1 }), /timeout/);
  await assert.rejects(executeAgentHandoff(envelope(), async () => true, { registry: [] }), /Set/);
});
