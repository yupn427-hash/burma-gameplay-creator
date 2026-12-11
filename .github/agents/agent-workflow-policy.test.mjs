import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const teamPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);

test("Agent Team workflow supports authorized dispatch and publishes a normal PR", async () => {
  const workflow = await readFile(teamPath, "utf8");
  assert.match(workflow, /^on:\n  issues:\n    types: \[opened, labeled\]\n  workflow_dispatch:/m);
  assert.match(workflow, /^  workflow_call:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.match(workflow, /^  issues:\n    types: \[opened, labeled\]/m);
  assert.match(workflow, /Only the repository Owner may start the Agent Team workflow/);
  assert.match(workflow, /task_id:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /issue_number:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /attempt_count:\n\s+description:[^\n]*\n\s+required: true/);
  assert.match(workflow, /task_mode:\n\s+description:[^\n]*\n\s+required: true\n\s+type: choice\n\s+options:\n\s+- queue\n\s+- direct_issue/);
  assert.match(workflow, /context_artifact_run_id:\n\s+description:[^\n]*\n\s+required: false\n\s+type: string/);
  assert.match(workflow, /case "\$TASK_MODE" in[\s\S]*?queue\)[\s\S]*?CONTEXT_ARTIFACT_RUN_ID.*requires context_artifact_run_id[\s\S]*?app_issue\)[\s\S]*?app-issue-\$ISSUE_NUMBER[\s\S]*?direct_issue\)[\s\S]*?CONTEXT_ARTIFACT_RUN_ID.*must not include queue context[\s\S]*?DISPATCHER_RUN_ID.*requires dispatcher_run_id/);
  assert.match(workflow, /RUNTIME_SHA.*requires exact runtime_sha/);
  assert.match(workflow, /agent-task-attempt-v1/);
  assert.match(workflow, /already been reserved/);
  assert.match(workflow, /queue-task-id: \$TASK_ID/);
  assert.match(workflow, /group: ai-agent-team-\$\{\{ inputs\.task_id \|\| format\('app-issue-\{0\}', github\.event\.issue\.number\) \}\}-\$\{\{ inputs\.attempt_count/);
  assert.doesNotMatch(workflow, /gh workflow run|gh run rerun|gh workflow rerun/);
  assert.match(workflow, /gh pr create --base main/);
  assert.doesNotMatch(workflow, /gh pr create --draft/);
  assert.doesNotMatch(workflow, /owner-review-gate|agent-pr-approval|environment:/);
  assert.doesNotMatch(workflow, /gh pr merge|gh pr ready/);
  assert.match(workflow, /The workflow publishes a validated PR; the repository Owner must review and merge it manually/);
});

test("Agent validation isolates Check 6 and restores trusted Debugger context", async () => {
  const workflow = await readFile(teamPath, "utf8");
  const ciWorkflow = await readFile(new URL("../workflows/ci.yml", import.meta.url), "utf8");
  const source = await readFile(new URL("./run-agents.mjs", import.meta.url), "utf8");
  assert.ok(workflow.includes("! -name 'check-6-harness.test.mjs'"));
  assert.ok(workflow.includes("docker run --rm"));
  assert.ok(workflow.includes("--network none"));
  assert.ok(workflow.includes("node --test .github/agents/check-6-harness.test.mjs"));
  assert.ok(workflow.includes("qa-review-repaired:"));
  assert.ok(workflow.includes("needs: [generate, debug-repair]"));
  assert.ok(workflow.includes("Run provider-fallback QA against exact repaired patch (read-only)"));
  assert.ok(ciWorkflow.includes("docker pull node:22"));
  assert.ok(ciWorkflow.includes("--network none"));
  assert.ok(ciWorkflow.includes("node --test .github/agents/check-6-harness.test.mjs"));
  assert.ok(workflow.includes("AGENT_QUEUE_SNAPSHOT_PATH: ${{ inputs.context_artifact_run_id != '' && '/tmp/debugger-agent-context/queue.json' || '' }}"));
  assert.ok(workflow.includes("AGENT_TASK_ID: ${{ inputs.context_artifact_run_id != '' && inputs.task_id || '' }}"));
  assert.ok(workflow.includes("agent-queue-context-${{ inputs.context_artifact_run_id }}"));
  assert.ok(source.includes("never cite package.json, lockfiles, root configuration files, workflow files, or other repository metadata"));
});


test("Evaluate, Goal Plan and baseline Vitest run as independent parallel jobs", async () => {
  const workflow = await readFile(teamPath, "utf8");
  assert.match(workflow, /^  preflight:/m);
  assert.match(workflow, /^  goal-plan:/m);
  assert.match(workflow, /^  vitest:/m);
  const generate = workflow.slice(workflow.indexOf("  generate:"), workflow.indexOf("  qa-review:"));
  assert.match(generate, /needs: \[preflight, goal-plan, vitest\]/);
  assert.match(workflow, /node \.github\/agents\/run-agents\.mjs plan/);
  assert.match(workflow, /AGENT_GOAL_PLAN_INPUT_PATH:/);
  assert.match(workflow, /Run baseline Vitest/);
  assert.match(workflow, /steps\.kind\.outputs\.content_only != 'true'/);
});

test("Content-only tasks publish a complete content result and skip QA and Vitest", async () => {
  const workflow = await readFile(teamPath, "utf8");
  const source = await readFile(new URL("./run-agents.mjs", import.meta.url), "utf8");
  assert.match(workflow, /run-agents\.mjs content/);
  assert.match(workflow, /publish-content:/);
  assert.match(workflow, /agent-content-result-/);
  assert.match(workflow, /Thumbnail Idea/);
  assert.match(workflow, /Thumbnail Text/);
  assert.match(workflow, /Color Suggestion/);
  assert.match(source, /MODE === "content"/);
  assert.match(source, /thumbnail_idea/);
  assert.match(source, /thumbnail_text/);
  assert.match(source, /color_suggestion/);
});

test("Every Issue completion path publishes Status, Result and PR link idempotently", async () => {
  const workflow = await readFile(teamPath, "utf8");
  const finalMarkerCount = (workflow.match(/agent-task-final:\$RUN_ID:\$RUN_ATTEMPT/g) || []).length;
  assert.ok(finalMarkerCount >= 3);
  assert.match(workflow, /\*\*Status:\*\* COMPLETED/);
  assert.match(workflow, /\*\*Status:\*\* FAILED/);
  assert.match(workflow, /\*\*Result:\*\*/);
  assert.match(workflow, /\*\*PR link:\*\*/);
});
