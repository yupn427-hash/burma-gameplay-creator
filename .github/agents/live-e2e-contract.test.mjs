import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflowPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);
const releaseTestPath = new URL("./queue-release.integration.test.mjs", import.meta.url);
const resumeTestPath = new URL("./queue-resume.integration.test.mjs", import.meta.url);
const resumeDrillPath = new URL("../workflows/agent-team-resume-drill.yml", import.meta.url);

function jobBlock(workflow, name) {
  const start = workflow.indexOf("\n  " + name + ":");
  assert.ok(start >= 0, "Missing workflow job: " + name);
  const nextPattern = /\n  [a-z][a-z0-9_-]*:\n/g;
  nextPattern.lastIndex = start + 1;
  const next = nextPattern.exec(workflow);
  return workflow.slice(start, next ? next.index : workflow.length);
}

test("live queue execution remains connected from claim through QA, Security, Release and reconciliation", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  assert.match(workflow, /node \.github\/agents\/agent-queue-dispatcher\.mjs prepare/);
  const prepare = jobBlock(workflow, "prepare");
  assert.match(prepare, /claimed:.*steps\.dispatch\.outputs\.claimed/);
  const dev = jobBlock(workflow, "dev");
  assert.match(dev, /needs: \[prepare, pm, architect\]/);
  const recovery = jobBlock(workflow, "recovery");
  assert.match(recovery, /needs: \[prepare, pm, architect, dev, peer-consultation\]/);
  assert.match(recovery, /buildFreshSourceContext/);
  assert.match(recovery, /git",\["apply","--check","--recount"/);
  assert.match(recovery, /validateAppliedPaths/);
  const qa = jobBlock(workflow, "qa");
  assert.match(qa, /needs: \[dev, recovery\]/);
  const security = jobBlock(workflow, "security-gate");
  assert.match(security, /needs: \[dev, recovery, debugger\]/);
  const release = jobBlock(workflow, "release");
  assert.match(release, /needs: \[prepare, pm, architect, dev, recovery, qa, security-gate, debugger\]/);
  assert.match(release, /needs\.security-gate\.outputs\.is_safe == 'true'/);
  assert.match(release, /needs\.qa\.outputs\.passed == 'true'/);
  const finalize = jobBlock(workflow, "queue-finalize");
  assert.match(finalize, /needs: \[prepare, pm, architect, dev, peer-consultation, recovery, qa, security-gate, debugger, release, resume-guidance\]/);
  assert.match(finalize, /node \.github\/agents\/agent-queue-dispatcher\.mjs finalize/);
});

test("release and resume integration suites verify exact-SHA reconciliation and same-task checkpoint resume", async () => {
  const releaseTest = await readFile(releaseTestPath, "utf8");
  const resumeTest = await readFile(resumeTestPath, "utf8");
  assert.match(releaseTest, /exact-SHA release gates pass/);
  assert.match(releaseTest, /main_ci_run_id/);
  assert.match(releaseTest, /deployment_run_id/);
  assert.match(resumeTest, /restores an interrupted task and resumes the same task/);
  assert.match(resumeTest, /resumedTask\.id, TASK_ID/);
  assert.match(resumeTest, /resumedTask\.attempt_count, 2/);
});

test("the artifact-only resume drill is not represented as proof of live provider or queue execution", async () => {
  const drill = await readFile(resumeDrillPath, "utf8");
  assert.match(drill, /SIMULATED_PROVIDER_QUOTA_EXHAUSTED/);
  assert.doesNotMatch(drill, /GEMINI_API_KEY|GROQ_API_KEY|secrets\./);
});
