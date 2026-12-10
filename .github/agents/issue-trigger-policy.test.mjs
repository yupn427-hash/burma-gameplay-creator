import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APPROVAL_LABEL, createTaskOutputDelimiter, evaluateIssueTrigger, validateTaskInput } from "./issue-trigger-policy.mjs";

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


test("classifies issue input without the task marker", () => {
  const result = validateTaskInput({ eventName: "issues", issueBody: "A task without its marker" });
  assert.equal(result.valid, false);
  assert.equal(result.errorKind, "task_input_error");
  assert.equal(result.reasonCode, "missing_task_marker");
});

test("classifies marker-only and whitespace-only issue input as empty_task", () => {
  for (const issueBody of [
    "<!-- ai-agent-task -->",
    "  <!-- ai-agent-task -->  ",
    "<!-- ai-agent-task -->\n   \n\t",
  ]) {
    const result = validateTaskInput({ eventName: "issues", issueBody });
    assert.equal(result.valid, false);
    assert.equal(result.errorKind, "task_input_error");
    assert.equal(result.reasonCode, "empty_task");
  }
});

test("accepts issue task text at exactly 5000 characters", () => {
  const result = validateTaskInput({
    eventName: "issues",
    issueBody: "<!-- ai-agent-task -->\n" + "a".repeat(5000),
  });
  assert.equal(result.valid, true);
  assert.equal(Array.from(result.task).length, 5000);
});

test("rejects issue task text at 5001 characters", () => {
  const result = validateTaskInput({
    eventName: "issues",
    issueBody: "<!-- ai-agent-task -->\n" + "a".repeat(5001),
  });
  assert.equal(result.valid, false);
  assert.equal(result.reasonCode, "task_too_long");
});

test("preserves valid multiline issue task text", () => {
  const result = validateTaskInput({
    eventName: "issues",
    issueBody: "Issue title\n<!-- ai-agent-task -->\nFirst line\nSecond line",
  });
  assert.equal(result.valid, true);
  assert.equal(result.task, "Issue title\nFirst line\nSecond line");
});

test("validates workflow_dispatch task input without requiring an issue marker", () => {
  const result = validateTaskInput({
    eventName: "workflow_dispatch",
    inputTask: "  Manual task\nwith details  ",
  });
  assert.equal(result.valid, true);
  assert.equal(result.task, "Manual task\nwith details");
});

test("classifies empty and oversized workflow_dispatch input", () => {
  const empty = validateTaskInput({ eventName: "workflow_dispatch", inputTask: " \n " });
  const oversized = validateTaskInput({
    eventName: "workflow_dispatch",
    inputTask: "a".repeat(5001),
  });
  assert.equal(empty.reasonCode, "empty_task");
  assert.equal(oversized.reasonCode, "task_too_long");
});

test("CLI writes a structured task_input_error output before exiting unsuccessfully", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-validation-"));
  const outputPath = path.join(dir, "output.txt");
  try {
    assert.throws(() => {
      execFileSync(process.execPath, [".github/agents/issue-trigger-policy.mjs"], {
        env: {
          ...process.env,
          MODE: "validate-task",
          EVENT_NAME: "issues",
          ISSUE_BODY: "<!-- ai-agent-task -->",
          GITHUB_OUTPUT: outputPath,
        },
        stdio: "pipe",
      });
    });
    const output = fs.readFileSync(outputPath, "utf8");
    assert.match(output, /error_kind=task_input_error/);
    assert.match(output, /error_reason=empty_task/);
    assert.match(output, /error_message=Task input validation failed: empty_task\./);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


const workflowSource = fs.readFileSync(".github/workflows/ai-agent-team.yml", "utf8");
const queueWorkflowSource = fs.readFileSync(".github/workflows/autonomous-agent-queue.yml", "utf8");
const orchestratorWorkflowSource = fs.readFileSync(".github/workflows/self-driving-roadmap-orchestrator.yml", "utf8");

test("T07 propagates task_error_reason through the generate job output", () => {
  assert.match(workflowSource, /task_error_reason: \$\{\{ steps\.task\.outputs\.error_reason \}\}/);
});

test("T08 writes task validation reason_code as a distinct failure-report property", () => {
  assert.match(workflowSource, /--arg reason "\$TASK_ERROR_REASON"/);
  assert.match(workflowSource, /reason_code: \$reason/);
});

test("T09 preserves a valid structured provider failure kind and payload", () => {
  const validation = workflowSource.indexOf("jq -e 'type == \"object\" and (.kind | type == \"string\") and (.kind | length > 0)'");
  const copy = workflowSource.indexOf("cp /tmp/agent-error/agent-error.json /tmp/agent-error.json");
  assert.ok(validation >= 0, "provider artifact must be validated before use");
  assert.ok(copy > validation, "valid provider artifact must be copied unchanged");
});

test("T10 classifies a missing provider failure artifact as unknown_error", () => {
  assert.match(workflowSource, /else\s+printf '\{"kind":"unknown_error","reason_code":"unknown_error"/);
  assert.match(workflowSource, /Agent workflow failed before a valid structured provider error was recorded/);
});

test("T11 rejects an invalid provider failure artifact and falls back to unknown_error", () => {
  assert.match(workflowSource, /\[ -s \/tmp\/agent-error\/agent-error\.json \] && jq -e/);
  assert.match(workflowSource, /type == "object" and \(\.kind \| type == "string"\)/);
  assert.match(workflowSource, /reason_code":"unknown_error"/);
});

test("T12 gives task_input_error precedence over a provider failure artifact", () => {
  const taskBranch = workflowSource.indexOf('if [ "$TASK_ERROR_KIND" = "task_input_error" ]');
  const providerBranch = workflowSource.indexOf('elif [ -s /tmp/agent-error/agent-error.json ]');
  assert.ok(taskBranch >= 0);
  assert.ok(providerBranch > taskBranch);
});

test("allows an idempotency attempt to be reserved again only after a release event", () => {
  assert.match(workflowSource, /agent-task-attempt-\(v1\|release-v1\)/);
  assert.match(queueWorkflowSource, /agent-task-attempt-release-v1/);
  assert.match(workflowSource, /LAST_ATTEMPT_EVENT/);
  assert.match(workflowSource, /tail -n 1/);
  assert.match(workflowSource, /if \[ "\$LAST_ATTEMPT_EVENT" = "\$MARKER" \]/);
});

test("normalizes only same-run reusable orchestrator calls for existing owner-only policy checks", () => {
  const normalized = "inputs.orchestrator_run_id != '' && inputs.orchestrator_run_id == github.run_id && 'workflow_dispatch' || github.event_name";
  assert.equal(workflowSource.split(normalized).length - 1, 2);
  assert.match(orchestratorWorkflowSource, /orchestrator_run_id:\s*\$\{\{\s*github\.run_id\s*\}\}/);
});

test("T13 retries a colliding output delimiter and safely preserves special multiline task data", () => {
  const generatedIds = ["collision-id", "unique-id"];
  const collisionTask = "First line\nTASK_collisionid\nLast line";
  const delimiter = createTaskOutputDelimiter(collisionTask, () => generatedIds.shift());
  assert.equal(delimiter, "TASK_uniqueid");
  assert.equal(generatedIds.length, 0);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-output-special-"));
  const outputPath = path.join(dir, "output.txt");
  const task = 'First line\nTASK_COLLISION\nquotes: "double" and \'single\'\nshell text: $(not-executed); & <tag>';
  try {
    execFileSync(process.execPath, [".github/agents/issue-trigger-policy.mjs"], {
      env: {
        ...process.env,
        MODE: "validate-task",
        EVENT_NAME: "workflow_dispatch",
        INPUT_TASK: task,
        GITHUB_OUTPUT: outputPath,
      },
      stdio: "pipe",
    });
    const output = fs.readFileSync(outputPath, "utf8");
    const match = output.match(/^task<<([A-Za-z0-9_]+)\n([\s\S]*?)\n\1\nerror_kind=/);
    assert.ok(match, "task output must use a matching unique delimiter");
    assert.equal(match[2], task);
    assert.match(output, /error_kind=\nerror_reason=\nerror_message=\n$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("strips private App Task Center user markers from issue task text", () => {
  const result = validateTaskInput({
    eventName: "issues",
    issueBody: "<!-- ai-agent-task -->\\n<!-- app-agent-task-user:auth-user-id -->\\nImplement the requested change",
  });
  assert.equal(result.valid, true);
  assert.equal(result.task, "Implement the requested change");
});
