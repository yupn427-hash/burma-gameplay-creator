import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const queuePath = new URL("../workflows/autonomous-agent-queue.yml", import.meta.url);
const teamPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);
const dispatcherAutoPath = new URL("../workflows/dispatcher-auto-run.yml", import.meta.url);
const auditPath = new URL("../workflows/app-audit-agent.yml", import.meta.url);

test("Queue Dispatcher is manual-only and never dispatches or reruns workflows", async () => {
  const workflow = await readFile(queuePath, "utf8");
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  schedule:/m);
  assert.doesNotMatch(workflow, /gh workflow run|gh run rerun|gh workflow rerun/);
  assert.match(workflow, /Only the repository Owner may prepare and claim Agent Queue tasks/);
  assert.match(workflow, /Agent Team has NOT been started/);
  assert.match(workflow, /Owner must open \*\*Actions → AI Agent Team → Run workflow\*\*/);
});

test("Agent Team accepts Owner-authorized manual or verified Dispatcher workflow_dispatch handoffs", async () => {
  const workflow = await readFile(teamPath, "utf8");
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.doesNotMatch(workflow, /^  issues:/m);
  assert.match(workflow, /Only the repository Owner may start the Agent Team workflow/);
  assert.match(workflow, /task_id:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /task_mode:\n\s+description:[^\n]*\n\s+required: true\n\s+type: choice/);
  assert.ok(workflow.includes("AGENT_TASK_MODE: ${{ inputs.task_mode }}"));
  assert.ok(workflow.includes("Queue mode requires a validated context_artifact_run_id."));
  assert.ok(workflow.includes("Direct Issue mode must not include a queue context artifact."));
  assert.match(workflow, /issue_number:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /attempt_count:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /context_artifact_run_id:\n\s+description:[^\n]*\n\s+required: false/);
  assert.match(workflow, /dispatcher_run_id:\n\s+description:[^\n]*\n\s+required: false/);
  assert.match(workflow, /dispatcher-auto-run\.mjs verify-handoff/);
  assert.match(workflow, /inputs\.context_artifact_run_id != ''/);
  assert.match(workflow, /inputs\.dispatcher_run_id != ''/);
  assert.match(workflow, /agent-task-attempt-v1/);
  assert.match(workflow, /already been reserved/);
  assert.match(workflow, /queue-task-id: \$TASK_ID/);
  assert.match(workflow, /group: ai-agent-team-\$\{\{ inputs\.task_id \}\}-\$\{\{ inputs\.attempt_count/);
  assert.doesNotMatch(workflow, /gh workflow run|gh run rerun|gh workflow rerun/);
  assert.match(workflow, /gh pr create --draft/);
  assert.doesNotMatch(workflow, /gh pr merge/);
  assert.match(workflow, /owner-review-gate:[\s\S]*environment:\n\s+name: agent-pr-approval/);
  assert.match(workflow, /The repository Owner must manually inspect the PR/);
  assert.doesNotMatch(workflow, /gh pr ready/);
});

test("Dispatcher sends verified Issue handoffs using explicit direct_issue mode", async () => {
  const workflow = await readFile(dispatcherAutoPath, "utf8");
  assert.ok(workflow.includes('inputs[task_mode]=direct_issue'));
});

test("App Audit remains a separate Manual-only workflow", async () => {
  const workflow = await readFile(auditPath, "utf8");
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.doesNotMatch(workflow, /^  schedule:/m);
});

test("App Audit approval markers use whitespace-aware exact-line parsing", async () => {
  const source = await readFile(new URL("./run-agents.mjs", import.meta.url), "utf8");
  assert.ok(source.includes("TASK.match(/^\\s*APP_AUDIT_REPORT_SHA256="));
  assert.ok(source.includes("/^\\s*APP_AUDIT_OWNER_APPROVAL=YES\\s*$/im.test(TASK)"));
  assert.ok(source.includes("repository_owner: repositoryOwner"));
  assert.ok(!source.includes("TASK.match(/^\\\\s*APP_AUDIT_REPORT_SHA256="));
});
