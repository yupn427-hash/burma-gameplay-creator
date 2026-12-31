import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflowPath = new URL("../workflows/agent-team-resume-drill.yml", import.meta.url);
const guidancePath = new URL("./RESUMABLE_EXECUTION.md", import.meta.url);

test("resume drill is manual, boolean opt-in, isolated and requires no provider secrets", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  assert.match(workflow, /^on:\n  workflow_dispatch:/m);
  assert.match(workflow, /confirm_drill:/);
  assert.match(workflow, /type: boolean/);
  assert.match(workflow, /default: false/);
  assert.match(workflow, /if: \$\{\{ inputs\.confirm_drill \}\}/);
  assert.doesNotMatch(workflow, /type: choice|options:\s*\n\s*- no|inputs\.confirm_drill ==/);
  assert.doesNotMatch(workflow, /GEMINI_API_KEY|GROQ_API_KEY|secrets\./);
  assert.doesNotMatch(workflow, /wrangler deploy|bun run deploy|gh pr merge/);
});

test("resume drill creates an upstream artifact before its one-time simulated quota failure", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const checkpointStart = workflow.indexOf("\n  checkpoint:");
  const probeStart = workflow.indexOf("\n  resume-probe:", checkpointStart);
  assert.ok(checkpointStart >= 0 && probeStart > checkpointStart);
  const checkpoint = workflow.slice(checkpointStart, probeStart);
  const probe = workflow.slice(probeStart);
  assert.match(checkpoint, /name: agent-team-resume-drill-checkpoint/);
  assert.match(checkpoint, /overwrite: true/);
  assert.match(checkpoint, /retention-days: 30/);
  assert.match(probe, /needs: checkpoint/);
  assert.match(probe, /actions\/download-artifact@[0-9a-f]{40}/);
  assert.match(probe, /checkpoint\.created_on_attempt !== 1/);
  assert.match(probe, /github\.run_attempt == 1/);
  assert.match(probe, /SIMULATED_PROVIDER_QUOTA_EXHAUSTED/);
  assert.match(probe, /exit 75/);
  assert.match(probe, /github\.run_attempt > 1/);
  assert.match(probe, /RESUME_DRILL_PASSED/);
});

test("resume drill documentation explains the exact Android rerun procedure and test boundary", async () => {
  const guidance = await readFile(guidancePath, "utf8");
  assert.match(guidance, /Agent Team Resume Drill/);
  assert.match(guidance, /Re-run failed jobs/);
  assert.match(guidance, /Re-run all jobs/);
  assert.match(guidance, /does not call Gemini or Groq/);
  assert.match(guidance, /does not prove that a real provider quota response is handled/);
  assert.match(guidance, /boolean.*true|enable.*toggle/i);
});
