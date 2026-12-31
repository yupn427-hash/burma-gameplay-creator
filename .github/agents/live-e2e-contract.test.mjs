import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const workflowPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);
const dispatcherPath = new URL("./agent-queue-dispatcher.mjs", import.meta.url);
const releaseTestPath = new URL("./queue-release.integration.test.mjs", import.meta.url);
const resumeTestPath = new URL("./queue-resume.integration.test.mjs", import.meta.url);
const resumeDrillPath = new URL("../workflows/agent-team-resume-drill.yml", import.meta.url);
const benchmarkPath = new URL("./gemini-groq-coding-benchmark.mjs", import.meta.url);
const benchmarkWorkflowPath = new URL("../workflows/gemini-groq-coding-benchmark.yml", import.meta.url);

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
  const dispatcher = await readFile(dispatcherPath, "utf8");
  assert.match(workflow, /node \.github\/agents\/agent-queue-dispatcher\.mjs prepare/);
  const prepare = jobBlock(workflow, "prepare");
  assert.match(prepare, /claimed:.*steps\.dispatch\.outputs\.claimed/);
  const dev = jobBlock(workflow, "dev");
  assert.match(dev, /needs: \[prepare, pm, architect\]/);
  const recovery = jobBlock(workflow, "recovery");
  assert.match(recovery, /needs: \[prepare, pm, architect, dev, peer-consultation\]/);
  assert.match(recovery, /buildFreshSourceContext/);
  assert.match(recovery, /git", \["apply", "--check", "--recount"/);
  assert.match(recovery, /validateAppliedPaths/);
  const qa = jobBlock(workflow, "qa");
  assert.match(qa, /needs: \[dev, recovery\]/);
  const security = jobBlock(workflow, "security-gate");
  assert.match(security, /needs: \[dev, recovery, debugger\]/);
  const release = jobBlock(workflow, "release");
  assert.match(release, /needs: \[prepare, pm, architect, dev, recovery, qa, security-gate, debugger\]/);
  assert.match(release, /needs\.security-gate\.outputs\.is_safe == 'true'/);
  assert.match(release, /needs\.qa\.outputs\.passed == 'true'/);
  assert.match(release, /pr_url:.*steps\.publish\.outputs\.pr_url/);
  assert.match(release, /id: publish/);
  assert.match(release, /GITHUB_OUTPUT,"pr_url="\+pr/);
  const finalize = jobBlock(workflow, "queue-finalize");
  assert.match(finalize, /needs: \[prepare, pm, architect, dev, peer-consultation, recovery, qa, security-gate, debugger, release, resume-guidance\]/);
  assert.match(finalize, /node \.github\/agents\/agent-queue-dispatcher\.mjs finalize/);
  for (const stage of ["PREPARE", "PM", "ARCHITECT", "DEV", "PEER", "RECOVERY", "QA", "SECURITY", "DEBUGGER", "RELEASE", "RESUME"]) {
    assert.ok(finalize.includes("AGENT_STAGE_" + stage + ":"));
  }
  assert.match(dispatcher, /End-to-end stage evidence/);
  assert.match(finalize, /AGENT_RELEASE_PR_URL:.*needs\.release\.outputs\.pr_url/);
  assert.match(dispatcher, /Created\/reused PR/);
  assert.match(dispatcher, /Queue reconciliation: completed/);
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

test("Gemini vs Groq benchmark uses both providers, identical task fixtures and reports required metrics", async () => {
  const script = await readFile(benchmarkPath, "utf8");
  const workflow = await readFile(benchmarkWorkflowPath, "utf8");
  const syntax = spawnSync(process.execPath, ["--check", fileURLToPath(benchmarkPath)], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr || syntax.stdout);
  assert.match(script, /\["gemini", "groq"\]/);
  assert.match(script, /normalize-tags/);
  assert.match(script, /parse-positive-integer/);
  assert.match(script, /summarize-scores/);
  assert.match(script, /patch_apply_success_rate/);
  assert.match(script, /test_pass_rate/);
  assert.match(script, /retry_rate/);
  assert.match(workflow, /GEMINI_API_KEY/);
  assert.match(workflow, /GROQ_API_KEY/);
  assert.match(workflow, /confirm_benchmark/);
  assert.match(workflow, /gemini-groq-coding-benchmark\.mjs/);
});
