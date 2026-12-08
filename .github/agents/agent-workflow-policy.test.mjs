import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const queuePath = new URL("../workflows/autonomous-agent-queue.yml", import.meta.url);
const teamPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);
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

test("Agent Team starts only through an Owner-authorized manual dispatch and publishes Draft PRs", async () => {
  const workflow = await readFile(teamPath, "utf8");
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.doesNotMatch(workflow, /^  issues:/m);
  assert.match(workflow, /Only the repository Owner may start the Agent Team workflow/);
  assert.match(workflow, /task_id:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /issue_number:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /attempt_count:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /task_mode:\n\s+description:[^\n]*\n\s+required: true\n\s+type: choice\n\s+options:\n\s+- queue\n\s+- direct_issue/);
  assert.match(workflow, /context_artifact_run_id:\n\s+description:[^\n]*\n\s+required: false\n\s+type: string/);
  assert.match(workflow, /case "\$TASK_MODE" in[\s\S]*?queue\)[\s\S]*?CONTEXT_ARTIFACT_RUN_ID.*requires context_artifact_run_id[\s\S]*?direct_issue\)[\s\S]*?CONTEXT_ARTIFACT_RUN_ID.*must not include queue context[\s\S]*?DISPATCHER_RUN_ID.*positive Run ID when supplied/);
  assert.match(workflow, /Verify Owner-authorized manual Direct Issue \\(trusted inline validator\\)/);
  assert.match(workflow, /node --input-type=module <<'NODE'[\\s\\S]*?Issue was not created by the repository Owner/);
  assert.match(workflow, /Issue is missing dispatcher:auto/);
  assert.match(workflow, /exactly one ai-agent-task marker line/);
  assert.match(workflow, /exactly one Runtime SHA line/);
  assert.match(workflow, /after replacing its Runtime SHA with the validated runtime_sha/);
  assert.doesNotMatch(workflow, /manual-direct-issue\\.mjs verify/);
  assert.match(workflow, /inputs\.task_mode == 'direct_issue' && inputs\.dispatcher_run_id == ''/);
  assert.match(workflow, /inputs\.task_mode == 'direct_issue' && inputs\.dispatcher_run_id != ''/);
  assert.match(workflow, /if \[ "\$TASK_MODE" = "direct_issue" \]; then[\s\S]*?dispatcher-issue-\$ISSUE_NUMBER/);
  assert.match(workflow, /inputs\.context_artifact_run_id != ''/);
  assert.match(workflow, /RUNTIME_SHA.*requires exact runtime_sha/);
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
