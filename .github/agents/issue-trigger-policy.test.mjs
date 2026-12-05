import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APPROVAL_LABEL, evaluateIssueTrigger } from "./issue-trigger-policy.mjs";

const base = {
  eventName: "issues",
  issueState: "open",
  hasMarker: true,
  authorAssociation: "OWNER",
  labels: [],
  approvers: ["maintainer"],
};

test("allows manual workflow dispatch", () => {
  assert.equal(evaluateIssueTrigger({ eventName: "workflow_dispatch" }).allowed, true);
});

test("rejects unsupported events", () => {
  const result = evaluateIssueTrigger({ ...base, eventName: "push" });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /Unsupported event/);
});

test("rejects issues without the marker or with a closed state", () => {
  assert.equal(evaluateIssueTrigger({ ...base, action: "opened", hasMarker: false }).allowed, false);
  assert.equal(evaluateIssueTrigger({ ...base, action: "opened", issueState: "closed" }).allowed, false);
});

test("allows the repository owner on open and reopen", () => {
  assert.equal(evaluateIssueTrigger({ ...base, action: "opened" }).allowed, true);
  assert.equal(evaluateIssueTrigger({ ...base, action: "reopened" }).allowed, true);
});

test("rejects unsupported issue actions for the repository owner", () => {
  const result = evaluateIssueTrigger({ ...base, action: "edited" });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /Unsupported issue action/);
});

test("rejects unsupported issue actions for a non-owner issue author", () => {
  const result = evaluateIssueTrigger({ ...base, action: "edited", authorAssociation: "CONTRIBUTOR" });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /Unsupported issue action/);
});

test("rejects non-owner open and reopen without the approval label", () => {
  for (const authorAssociation of ["MEMBER", "COLLABORATOR", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "NONE"]) {
    const result = evaluateIssueTrigger({ ...base, action: "opened", authorAssociation });
    assert.equal(result.allowed, false, authorAssociation);
    assert.match(result.reason, /authorized labeler after creation/i);
  }
});

test("rejects pre-labeled non-owner issues on open or reopen", () => {
  for (const action of ["opened", "reopened"]) {
    const result = evaluateIssueTrigger({
      ...base,
      action,
      authorAssociation: "CONTRIBUTOR",
      labels: [APPROVAL_LABEL],
    });
    assert.equal(result.allowed, false);
    assert.match(result.reason, /authorized labeler after creation/);
  }
});

test("allows a non-owner issue labeled by an approved maintainer", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "maintainer",
    approvers: ["maintainer", "owner"],
  });
  assert.equal(result.allowed, true);
});

test("rejects a label applied by an unapproved user", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "stranger",
    approvers: ["maintainer"],
  });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /approved maintainer/);
});

test("rejects label events when the approver list is empty", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "maintainer",
    approvers: [],
  });
  assert.equal(result.allowed, false);
});

test("rejects owner label events to avoid duplicate runs", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "OWNER",
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "maintainer",
    approvers: ["maintainer"],
  });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /already trigger/);
});

test("rejects unrelated labels and missing marker on label events", () => {
  const unrelated = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    labels: ["bug"],
    labelName: "bug",
    senderLogin: "maintainer",
    approvers: ["maintainer"],
  });
  assert.equal(unrelated.allowed, false);

  const missingMarker = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    hasMarker: false,
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "maintainer",
    approvers: ["maintainer"],
  });
  assert.equal(missingMarker.allowed, false);
});

test("accepts comma-separated labels and approvers from workflow environment", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "COLLABORATOR",
    labels: "bug," + APPROVAL_LABEL,
    labelName: APPROVAL_LABEL,
    senderLogin: "maintainer",
    approvers: "owner, maintainer",
  });
  assert.equal(result.allowed, true);
});

test("CLI reads the GitHub event payload and writes workflow outputs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "issue-trigger-"));
  const eventPath = path.join(dir, "event.json");
  const outputPath = path.join(dir, "output.txt");
  fs.writeFileSync(
    eventPath,
    JSON.stringify({
      action: "opened",
      issue: {
        author_association: "OWNER",
        state: "open",
        body: "task\n<!-- ai-agent-task -->",
        labels: [],
      },
      sender: { login: "owner" },
    }),
  );
  try {
    execFileSync(process.execPath, [".github/agents/issue-trigger-policy.mjs"], {
      env: {
        ...process.env,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_OUTPUT: outputPath,
        EVENT_NAME: "issues",
        APPROVERS: "",
      },
    });
    const output = fs.readFileSync(outputPath, "utf8");
    assert.match(output, /allowed=true/);
    assert.match(output, /reason=Repository owner/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("matches approved maintainer logins case-insensitively", () => {
  const result = evaluateIssueTrigger({
    ...base,
    action: "labeled",
    authorAssociation: "CONTRIBUTOR",
    labels: [APPROVAL_LABEL],
    labelName: APPROVAL_LABEL,
    senderLogin: "Maintainer",
    approvers: "OWNER, maintainer",
  });
  assert.equal(result.allowed, true);
});
