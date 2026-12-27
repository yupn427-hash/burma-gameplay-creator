import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const teamPath = new URL("../workflows/ai-agent-team.yml", import.meta.url);
const ciPath = new URL("../workflows/ci.yml", import.meta.url);
const kernelPath = new URL("./agent-intelligence-kernel.mjs", import.meta.url);

async function readWorkflow() {
  return readFile(teamPath, "utf8");
}

async function readKernel() {
  return readFile(kernelPath, "utf8");
}

test("single workflow exposes owner issue, manual queue and scheduled queue execution", async () => {
  const workflow = await readWorkflow();
  assert.ok(workflow.includes('on:\n  schedule:\n    - cron: "0 */6 * * *"\n  issues:\n    types: [opened, labeled]\n  workflow_dispatch:'));
  assert.match(workflow, /^      issue_number:/m);
  assert.match(workflow, /required: false/);
  assert.ok(workflow.includes("group: ai-agent-team-${{ github.event.issue.number || inputs.issue_number || 'queue' }}"));
  assert.match(workflow, /^  prepare:/m);
  assert.ok(workflow.includes("node .github/agents/agent-queue-dispatcher.mjs prepare"));
  assert.ok(workflow.includes("validateQueueIssueHandoff"));
  assert.match(workflow, /^  pm:/m);
  assert.ok(workflow.includes("needs: [prepare]"));
  assert.match(workflow, /^  architect:/m);
  assert.match(workflow, /^  dev:/m);
  assert.match(workflow, /^  recovery:/m);
  assert.match(workflow, /^  qa:/m);
  assert.match(workflow, /^  security-gate:/m);
  assert.match(workflow, /^  debugger:/m);
  assert.match(workflow, /^  release:/m);
  assert.match(workflow, /^  queue-finalize:/m);
  assert.ok(workflow.includes("node .github/agents/agent-queue-dispatcher.mjs finalize"));
  assert.ok(workflow.includes("name: Verify owner-authorized queue context and task issue"));
  assert.ok(workflow.includes("validateDispatcherRun"));
  assert.ok(workflow.includes("verifyContext"));
  assert.ok(workflow.includes("validateQueueIssueHandoff"));
  assert.match(workflow, /HAS_MODEL_PROVIDER:.*GEMINI_API_KEY.*GROQ_API_KEY/);
  assert.doesNotMatch(workflow, /CLOUDFLARE_AI_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
  const jobBlocks = [];
  let currentJob = [];
  for (const line of workflow.split("\n")) {
    if (/^  [a-z][a-z0-9_-]+:$/.test(line)) {
      if (currentJob.length) jobBlocks.push(currentJob.join("\n"));
      currentJob = [line];
    } else if (currentJob.length) {
      currentJob.push(line);
    }
  }
  if (currentJob.length) jobBlocks.push(currentJob.join("\n"));
  const issueNumberConsumers = jobBlocks.filter((block) => block.includes("needs.prepare.outputs.issue_number"));
  assert.ok(issueNumberConsumers.length >= 6);
  for (const block of issueNumberConsumers) {
    const needsLine = block.split("\n").find((line) => line.startsWith("    needs:"));
    assert.ok(needsLine && needsLine.includes("prepare"), "Every job that reads prepare outputs must depend on prepare directly.");
  }
  assert.doesNotMatch(workflow, /^  workflow_call:/m);
  assert.doesNotMatch(workflow, /^  push:/m);
  assert.doesNotMatch(workflow, /autonomous-agent-queue\.yml|self-driving-roadmap-orchestrator\.yml/);
});
test("DEV keeps AI credentials out of patch application and GitHub credentials out of both", async () => {
  const workflow = await readWorkflow();
  const generationStart = workflow.indexOf("      - name: DEV Agent - Native provider runtime (API credentials only)");
  const applyStart = workflow.indexOf("      - name: Validate allowlist and apply patch in clean environment");
  const pushStart = workflow.indexOf("      - name: Commit and push Issue branch");
  assert.ok(generationStart >= 0);
  assert.ok(applyStart > generationStart);
  assert.ok(pushStart > applyStart);

  const generation = workflow.slice(generationStart, applyStart);
  const apply = workflow.slice(applyStart, pushStart);
  assert.match(generation, /GEMINI_API_KEY:/);
  assert.match(generation, /GROQ_API_KEY:/);
  assert.doesNotMatch(generation, /runQwenCode/);
  assert.doesNotMatch(generation, /qwen-code-runtime/);
  assert.doesNotMatch(generation, /Qwen Code/);
  assert.match(generation, /callAgentJson/);
  assert.doesNotMatch(generation, /GH_TOKEN:/);
  assert.doesNotMatch(apply, /GEMINI_API_KEY|GROQ_API_KEY|GH_TOKEN/);
  assert.match(apply, /Patch paths must be a non-empty subset of PM files_to_change/);
  assert.match(apply, /Applied file list is empty, differs from declared patch paths, or is outside PM allowlist/);
  assert.match(apply, /git",\["apply","--recount","--check"/);
  assert.match(apply, /Renames and cross-path patches are prohibited/);
  assert.match(apply, /protected path/);
  assert.ok(apply.includes("dev-changed-files.nul"));
  assert.ok(apply.includes('["diff","--name-only","-z"]'));
  assert.ok(apply.includes('["ls-files","--others","--exclude-standard","-z"]'));
  assert.ok(apply.includes('["check-ignore","-q","--no-index","--",'));
  assert.ok(apply.includes("ignoredPatchPaths"));
  assert.ok(apply.includes("declared.size"));
  assert.ok(apply.includes("fs.lstatSync(file).isFile()"));
  assert.ok(apply.includes("invalidFileTypes"));

  const pushEnd = workflow.indexOf("\n  qa:", pushStart);
  assert.ok(pushEnd > pushStart);
  const push = workflow.slice(pushStart, pushEnd);
  assert.ok(push.indexOf("gh auth setup-git") >= 0);
  assert.ok(push.indexOf("gh auth setup-git") < push.indexOf('if [[ "$DEV_NO_CHANGE"'));
  assert.ok(push.includes("git add --all --pathspec-from-file=/tmp/dev-changed-files.nul --pathspec-file-nul"));
  assert.ok(push.includes('git fetch origin "refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"'));
  assert.ok(!push.includes("git add -- src"));
  assert.ok(push.includes("No-change branch already exists with different content; refusing to overwrite it"));
});

test("DEV does not run route generation, build, or deployment commands", async () => {
  const workflow = await readWorkflow();
  const devStart = workflow.indexOf("\n  dev:");
  const qaStart = workflow.indexOf("\n  qa:", devStart);
  assert.ok(devStart >= 0);
  assert.ok(qaStart > devStart);
  const dev = workflow.slice(devStart, qaStart);
  assert.doesNotMatch(dev, /generate:routes|bun run build|wrangler deploy|bun run deploy/);
  assert.match(dev, /persist-credentials: false/);
  assert.match(dev, /gh auth setup-git/);
});

test("Security Gate is deterministic, exact-diff scoped, provider-independent and fails closed", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  security-gate:");
  const end = workflow.indexOf("\n  debugger:", start);
  assert.ok(start >= 0);
  assert.ok(end > start);
  const gate = workflow.slice(start, end);
  assert.match(gate, /needs: \[dev, recovery, debugger\]/);
  assert.match(gate, /outputs:\n      is_safe: \$\{\{ steps\.security\.outputs\.is_safe \}\}/);
  assert.match(gate, /scanAddedLines/);
  assert.match(gate, /plan\.files_to_change/);
  assert.match(gate, /commit_sha/);
  assert.doesNotMatch(gate, /GEMINI_API_KEY|GROQ_API_KEY|callAgentJson|callAgentPayload/);
  assert.match(gate, /if \(!result\.is_safe\)/);
});

test("Debugger is limited to QA failures and cannot repair Security Gate failures", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  debugger:");
  const end = workflow.indexOf("\n  release:", start);
  assert.ok(start >= 0);
  assert.ok(end > start);
  const debuggerJob = workflow.slice(start, end);
  assert.match(debuggerJob, /needs: \[prepare, dev, recovery, qa\]/);
  assert.match(debuggerJob, /needs\.qa\.outputs\.passed != 'true'/);
  assert.doesNotMatch(debuggerJob, /needs\.security-gate|security-fail\.json/);
});

test("Release requires QA success or a repair and an explicit safe Security Gate verdict", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  release:");
  assert.ok(start >= 0);
  const release = workflow.slice(start);
  assert.match(release, /needs: \[prepare, pm, architect, dev, recovery, qa, security-gate, debugger\]/);
  assert.match(release, /needs\.security-gate\.result == 'success'/);
  assert.match(release, /needs\.security-gate\.outputs\.is_safe == 'true'/);
  assert.match(release, /needs\.qa\.outputs\.passed == 'true'/);
  assert.match(release, /needs\.debugger\.outputs\.repaired == 'true'/);
  assert.doesNotMatch(release, /gh pr merge|gh pr ready|wrangler deploy|bun run deploy/);
});


test("Recovery Agent runs after DEV failure with rebuilt source and exact PM allowlist", async () => {
  const workflow = await readWorkflow();
  const helper = await readFile(new URL("./recovery-patch-validation.mjs", import.meta.url), "utf8");
  const start = workflow.indexOf("\n  recovery:");
  const end = workflow.indexOf("\n  qa:", start);
  assert.ok(start >= 0);
  assert.ok(end > start);
  const recovery = workflow.slice(start, end);
  assert.match(recovery, /needs: \[prepare, pm, architect, dev, peer-consultation\]/);
  assert.match(recovery, /needs\.dev\.outputs\.dev_failed == 'true'/);
  assert.match(recovery, /GEMINI_API_KEY:/);
  assert.match(recovery, /GROQ_API_KEY:/);
  assert.match(recovery, /uses: oven-sh\/setup-bun@[0-9a-f]{40}/);
  assert.match(recovery, /bun-version: 1\.4\.4/);
  assert.match(recovery, /bun install --frozen-lockfile --ignore-scripts/);
  assert.ok(recovery.indexOf("bun install --frozen-lockfile --ignore-scripts") < recovery.indexOf("agent-evidence-enforcement.mjs"));
  assert.match(recovery, /EXACT SOURCE CONTEXT/);
  assert.match(recovery, /buildAgentSourceContext\(file, current, taskText, perFileBudget\)/);
  assert.doesNotMatch(recovery, /fresh\.length > 18000/);
  assert.match(recovery, /buildAgentUnifiedPatch\(candidate\.edits, allowed/);
  assert.match(recovery, /git", \["apply", "--check", "--recount"/);
  assert.match(recovery, /validateUnifiedPatch\(built\.patch, allowed\)/);
  assert.match(recovery, /validateAppliedPaths/);
  assert.match(recovery, /force-with-lease/);
  assert.match(recovery, /STRUCTURED EDIT REGENERATION REQUIRED/);
  assert.match(recovery, /preferredProvider/);
  assert.match(helper, /exact PM allowlist/);
  assert.match(recovery, /agent-recovery-diagnostics/);
});
test("DEV and Recovery use bounded exact-line source context while Debugger retains its separate context builder", async () => {
  const workflow = await readWorkflow();
  const kernel = await readKernel();
  assert.match(kernel, /export function buildAgentSourceContext/);
  assert.match(kernel, /export function buildCompleteAgentSourceContext/);
  assert.match(kernel, /result\.length > budget/);
  assert.match(kernel, /EXACT SOURCE LINES/);
  assert.match(kernel, /export function buildAgentUnifiedPatch/);
  assert.match(kernel, /validateAgentSourceEdits/);
  assert.match(kernel, /"-C", directory, "diff"/);
  assert.match(kernel, /exactly once/);
  assert.equal([...workflow.matchAll(/buildAgentUnifiedPatch\(candidate\.edits/g)].length, 2);
  assert.equal([...workflow.matchAll(/const MAX_AGENT_REQUEST_CHARS = 48000/g)].length, 2);
  assert.equal([...workflow.matchAll(/const sourceBudget = 24000/g)].length, 2);
  assert.equal([...workflow.matchAll(/const separatorBudget = Math\.max\(0, targetPaths\.length - 1\) \* 2/g)].length, 2);
  assert.equal([...workflow.matchAll(/Math\.floor\(\(sourceBudget - separatorBudget\) \/ targetPaths\.length\)/g)].length, 2);
  assert.equal([...workflow.matchAll(/import \{[\s\S]{0,160}buildAgentUnifiedPatch/g)].length, 2);
  assert.doesNotMatch(workflow, /context\.length > 18000|fresh\.length > 18000|Math\.max\(2500, Math\.floor\(14000 \/ allowed\.length\)\)/);
  assert.doesNotMatch(workflow, /maxOutputTokens|max_completion_tokens|max_tokens/);
  assert.match(workflow, /callAgentPayload\(\{role:"debugger"/);
  assert.match(workflow, /callAgentJson\(\{/);
  assert.match(workflow, /maximum 5 attempts/);
  assert.match(workflow, /Debugger patch violates PM allowlist/);
  assert.match(workflow, /apply", "--check", "--recount/);
  assert.match(workflow, /Never truncate source lines/);
});
test("PM and Architect retry malformed model responses with the secondary provider", async () => {
  const workflow = await readWorkflow();
  const pmStart = workflow.indexOf("\n  pm:");
  const archStart = workflow.indexOf("\n  architect:", pmStart);
  const devStart = workflow.indexOf("\n  dev:", archStart);
  const pm = workflow.slice(pmStart, archStart);
  const architect = workflow.slice(archStart, devStart);
  assert.match(pm, /PM response invalid after provider fallback/);
  assert.match(pm, /Gemini PM returned invalid JSON\/schema; retrying with Groq/);
  assert.match(architect, /Architect response invalid after provider fallback/);
  assert.match(architect, /Gemini Architect returned invalid JSON\/schema; retrying with Groq/);
});


test("QA Vitest and verdict run without AI provider credentials", async () => {
  const workflow = await readWorkflow();
  const qaStart = workflow.indexOf("\n  qa:");
  const securityStart = workflow.indexOf("\n  security-gate:", qaStart);
  const qa = workflow.slice(qaStart, securityStart);
  assert.match(qa, /QA - install and run Vitest without AI credentials/);
  assert.match(qa, /QA Agent - derive the result from deterministic Vitest evidence/);
  assert.match(qa, /TEST_STATUS: \$\{\{ steps\.test\.outputs\.test_status \}\}/);
  assert.doesNotMatch(qa, /GEMINI_API_KEY|GROQ_API_KEY|callAgentJson|callAgentPayload/);
});



test("QA pass/fail and diagnostics are fully deterministic and use no model credentials", async () => {
  const workflow = await readWorkflow();
  const qaStart = workflow.indexOf("\n  qa:");
  const securityStart = workflow.indexOf("\n  security-gate:", qaStart);
  const qa = workflow.slice(qaStart, securityStart);
  assert.match(qa, /const acceptance = evaluateAcceptanceEvidence\(/);
  assert.match(qa, /const passed = testStatus === 0 && acceptance\.passed/);
  assert.match(qa, /acceptance_matrix: acceptance/);
  assert.doesNotMatch(qa, /GEMINI_API_KEY|GROQ_API_KEY|callAgentJson|callAgentPayload/);
});



test("successful Recovery converts the DEV step failure into a successful workflow result", async () => {
  const workflow = await readWorkflow();
  const devStart = workflow.indexOf("\n  dev:");
  const recoveryStart = workflow.indexOf("\n  recovery:", devStart);
  const securityStart = workflow.indexOf("\n  security-gate:", recoveryStart);
  const debuggerStart = workflow.indexOf("\n  debugger:", securityStart);
  const releaseStart = workflow.indexOf("\n  release:", debuggerStart);
  const dev = workflow.slice(devStart, recoveryStart);
  const recovery = workflow.slice(recoveryStart, securityStart);
  const security = workflow.slice(securityStart, debuggerStart);
  const release = workflow.slice(releaseStart);
  assert.ok(dev.includes("continue-on-error: true"));
  assert.ok(dev.includes("dev_failed: ${{ steps.outcome.outputs.dev_failed }}"));
  assert.ok(dev.includes("Record DEV outcome for Recovery"));
  assert.ok(recovery.includes("needs.dev.outputs.dev_failed == 'true'"));
  assert.ok(security.includes("needs.dev.outputs.dev_failed != 'true'"));
  assert.ok(release.includes("needs.dev.outputs.dev_failed != 'true'"));
});


test("all embedded Node scripts in the Agent Team workflow pass node syntax validation", async () => {
  const workflow = await readWorkflow();
  const scripts = [...workflow.matchAll(/^ {10}node --input-type=module <<'NODE'\r?\n([\s\S]*?)^ {10}NODE$/gm)];
  assert.ok(scripts.length >= 7, "expected to validate every embedded Node script");
  const directory = await mkdtemp(join(tmpdir(), "agent-workflow-syntax-"));
  try {
    for (let index = 0; index < scripts.length; index += 1) {
      const file = join(directory, "script-" + index + ".mjs");
      await writeFile(file, scripts[index][1], "utf8");
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("CI retains Agent module syntax checks, maintenance tests and isolated Check 6", async () => {
  const ci = await readFile(ciPath, "utf8");
  assert.match(ci, /Agent module syntax checks/);
  assert.match(ci, /for file in \.github\/agents\/\*\.mjs; do node --check/);
  assert.match(ci, /Agent maintenance tests/);
  assert.match(ci, /find \.github\/agents -maxdepth 1 -type f -name '\*\.test\.mjs'/);
  assert.match(ci, /! -name 'check-6-harness\.test\.mjs'/);
  assert.match(ci, /docker run --rm/);
  assert.match(ci, /--network none/);
  assert.match(ci, /node --test \.github\/agents\/check-6-harness\.test\.mjs/);
});


test("active Agent Team keeps provider-backed generation separate from deterministic QA and Security", async () => {
  const workflow = await readWorkflow();
  assert.doesNotMatch(workflow, /gemini-3\.5-flash-lite/);
  assert.match(workflow, /gemini-3\.8-flash/);
  assert.match(workflow, /^  peer-consultation:/m);
  assert.match(workflow, /needs: \[prepare, pm, architect, dev, peer-consultation\]/);
  assert.doesNotMatch(workflow, /callAgentJson\(\{\s*role:\s*["']qa["']/);
  assert.doesNotMatch(workflow, /callAgentJson\(\{\s*role:\s*["']security["']/);
  assert.match(workflow, /scanAddedLines/);
  assert.match(workflow, /callAgentPayload\(\{[^}]*role:\s*["']pm["']/);
  assert.match(workflow, /callAgentPayload\(\{[^}]*role:\s*["']architect["']/);
  assert.match(workflow, /callAgentPayload\(\{[^}]*role:\s*["']debugger["']/);
  assert.match(workflow, /callAgentPayload\(\{[^}]*role:\s*["']release["']/);
  assert.match(workflow, /callAgentJson\(\{\s*role:\s*["']developer["']/);
  assert.match(workflow, /callAgentJson\(\{\s*role:\s*["']recovery["']/);
  assert.match(workflow, /AGENT_TEAM_STRUCTURE\.collaboration\.dev_failure/);
  assert.match(workflow, /AGENT_TEAM_STRUCTURE\.limits\.max_peer_agents/);
  assert.match(workflow, /PEER CONSULTATIONS \(untrusted hypotheses\)/);
  const recoveryPrompt = await readFile(new URL("./prompts/recovery.md", import.meta.url), "utf8");
  assert.match(recoveryPrompt, /exact immutable allowlist/);
});
test("Agent self-evolution is measurable and cannot change its immutable safety boundary", async () => {
  const workflow = await readWorkflow();
  const kernel = await readFile(new URL("./agent-intelligence-kernel.mjs", import.meta.url), "utf8");
  const profiles = JSON.parse(await readFile(new URL("./agent-intelligence-profiles.json", import.meta.url), "utf8"));
  assert.deepEqual(profiles.role_provider_order.security, ["groq", "gemini"]);
  assert.deepEqual(profiles.role_provider_order.developer, ["gemini", "groq"]);
  assert.match(kernel, /minimum_score_gain: 2/);
  assert.match(kernel, /\.github\/workflows\//);
  assert.match(kernel, /agent-workflow-policy\.test\.mjs/);
  assert.match(kernel, /independent_review_passed/);
  assert.match(workflow, /peer-consultation/);
});


test("provider-backed Agent prompts are externalized while QA and Security remain deterministic", async () => {
  const workflow = await readWorkflow();
  for (const role of ["peer-consultation", "recovery"]) {
    assert.match(workflow, new RegExp("prompts/" + role + "\\.md"));
    const prompt = await readFile(new URL("./prompts/" + role + ".md", import.meta.url), "utf8");
    assert.ok(prompt.trim().length > 100);
  }
  assert.match(workflow, /scanAddedLines/);
  assert.match(workflow, /evaluateAcceptanceEvidence\(/);
  assert.match(workflow, /acceptance_matrix: acceptance/);
  assert.doesNotMatch(workflow, /prompts\/qa\.md|prompts\/security\.md/);
  assert.match(workflow, /Peer consultation rejected an unsafe PM file path/);
  assert.match(workflow, /symlink escaped the repository root/);
});


test("only model-backed planning, coding and repair roles use provider response schemas", async () => {
  const workflow = await readWorkflow();
  for (const marker of [
    'role: "pm"',
    'role:"architect"',
    'role: "developer"',
    'role: "recovery"',
    'role:"debugger"',
    'role:"release"',
  ]) {
    assert.ok(workflow.includes(marker), "Missing routed role " + marker);
  }
  assert.doesNotMatch(workflow, /role:"qa"|role:"security"/);
  assert.match(workflow, /validatePlan\(value\);\s*return true/);
  assert.match(workflow, /validateArchitecture\(value\);\s*return true/);
  assert.match(workflow, /one to forty structured edits/);
  assert.match(workflow, /each edit must contain only path, find and replace string fields/);
  assert.match(workflow, /validateResult:\s*\(result\)\s*=>\s*\["root_causes", "recommended_actions", "risks"\]/);
});
test("editable team structure is loaded by the active workflow and cannot weaken guards", async () => {
  const workflow = await readWorkflow();
  const kernel = await readFile(new URL("./agent-intelligence-kernel.mjs", import.meta.url), "utf8");
  const structure = JSON.parse(await readFile(new URL("./agent-team-structure.json", import.meta.url), "utf8"));
  assert.match(kernel, /validateAgentTeamStructure/);
  assert.match(kernel, /security_gate_required !== true/);
  assert.match(kernel, /auto_merge_enabled !== false/);
  assert.deepEqual(structure.collaboration.dev_failure, ["peer_consultation", "peer_consultation_secondary"]);
  assert.deepEqual(structure.collaboration.qa_failure, ["debugger"]);
  assert.match(workflow, /AGENT_TEAM_STRUCTURE/);
});


test("PM planning uses relevant source evidence and caps plans at five unique files", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("const files = execFileSync");
  const end = workflow.indexOf("const prompt =", start);
  assert.ok(start >= 0 && end > start);
  const pm = workflow.slice(start, end);
  assert.match(pm, /const terms =/);
  assert.match(pm, /sourceCandidates/);
  assert.match(workflow, /RELEVANT SOURCE INDEX/);
  assert.match(pm, /Choose 1-5 exact implementation\/test paths/);
  assert.match(pm, /review_files/);
  assert.match(pm, /Include relevant test files in review_files/);
  assert.match(workflow, /files_to_change\.length>5/);
  assert.match(workflow, /new Set\(candidate\.files_to_change\)/);
  assert.match(workflow, /new Set\(plan\.files_to_change\)/);
  assert.match(workflow, /No relevant source matches were found/);
});

test("Architect verifies the actual selected source files before approving a PM plan", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  architect:");
  const end = workflow.indexOf("\n  dev:", start);
  assert.ok(start >= 0 && end > start);
  const architect = workflow.slice(start, end);
  assert.match(architect, /const sourceEvidence=reviewFiles\.map/);
  assert.match(architect, /SOURCE FILE:/);
  assert.match(architect, /actual contents/);
  assert.match(architect, /selected file is unrelated/);
  assert.match(architect, /sourceEvidence/);
  assert.match(architect, /const reviewTerms=/);
  assert.match(architect, /const treeLines=/);
  assert.match(architect, /slice\(0,120\)/);
  assert.match(architect, /slice\(0,6000\)/);
  assert.match(architect, /slice\(0,36\)/);
  assert.match(architect, /slice\(0,3500\)/);
  assert.match(architect, /slice\(0,10000\)/);
});

test("Gemini fallback catalog stays free-tier and centrally routed", async () => {
  const workflow = await readWorkflow();
  const kernel = await readKernel();
  assert.match(kernel, /models: Object\.freeze\(\["gemini-3\.8-flash", "gemini-3\.5-flash-lite", "gemini-3\.1-flash-lite"\]\)/);
  assert.match(kernel, /secret: "GEMINI_API_KEY"/);
  assert.doesNotMatch(workflow, /gemini-3\.5-flash-lite/);
  assert.doesNotMatch(workflow, /gemini-3\.1-flash-lite/);
});

test("active Agent Team workflow routes only through Gemini and Groq", async () => {
  const workflow = await readWorkflow();
  const providerSteps = workflow.split("GROQ_API_KEY: ${{ secrets.GROQ_API_KEY }}").length - 1;
  assert.equal(providerSteps, 7);
  assert.doesNotMatch(workflow, /CLOUDFLARE_AI_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
  const profiles = JSON.parse(await readFile(new URL("./agent-intelligence-profiles.json", import.meta.url), "utf8"));
  for (const [role, providers] of Object.entries(profiles.role_provider_order)) {
    assert.ok(providers.length >= 1 && providers.length <= 2, role + " must have a bounded Gemini/Groq route");
    assert.ok(providers.every((provider) => ["gemini", "groq"].includes(provider)), role + " must exclude Cloudflare inference");
  }
  assert.deepEqual(profiles.role_provider_order.qa, ["groq", "gemini"]);
  assert.deepEqual(profiles.role_provider_order.security, ["groq", "gemini"]);
});

test("live provider benchmarks are manual-only and never run as pull-request CI", async () => {
  const benchmark = await readFile(new URL("../workflows/non-gemini-model-benchmark.yml", import.meta.url), "utf8");
  assert.match(benchmark, /workflow_dispatch:/);
  assert.doesNotMatch(benchmark, /^\s*pull_request:/m);
  assert.doesNotMatch(benchmark, /github\.event_name == 'pull_request'/);
  assert.match(benchmark, /CLOUDFLARE_AI_API_TOKEN:.*secrets\.CLOUDFLARE_AI_API_TOKEN/);
  assert.doesNotMatch(benchmark, /CLOUDFLARE_API_TOKEN/);
});

test("scheduled provider-free maintenance remains read-only and independent of model credentials", async () => {
  const workflow = await readFile(new URL("../workflows/agent-maintenance.yml", import.meta.url), "utf8");
  assert.match(workflow, /schedule:\s*[\r\n]+\s*-\s*cron:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /if:\s*\$\{\{\s*github\.ref\s*==\s*'refs\/heads\/main'/);
  assert.match(workflow, /permissions:\s*[\r\n]+\s*actions:\s*read[\r\n]+\s*contents:\s*read/);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.match(workflow, /collect-maintenance-evidence\.mjs/);
  assert.match(workflow, /reconcile-agent-queue\.mjs/);
  assert.match(workflow, /queue-reconciliation\.patch/);
  assert.match(workflow, /queue-proposal/);
  assert.match(workflow, /manifest\.json/);
  assert.match(workflow, /GITHUB_SHA/);
  assert.match(workflow, /discovery-report\.mjs/);
  assert.match(workflow, /issues:\s*read/);
  assert.match(workflow, /pull-requests:\s*read/);
  assert.match(workflow, /retention-days:\s*30/);
  assert.doesNotMatch(workflow, /secrets\.|GEMINI_API_KEY|GROQ_API_KEY|CLOUDFLARE|OPENAI_API_KEY/);
  assert.doesNotMatch(workflow, /contents:\s*write|actions:\s*write|issues:\s*write|pull-requests:\s*write/);
  assert.doesNotMatch(workflow, /wrangler\s+deploy|deploy-cloudflare|github-build\.yml/);
});

test("DEV and Recovery accept minimal non-empty structured edits within the PM allowlist", async () => {
  const workflow = await readWorkflow();
  const kernel = await readKernel();
  const devStart = workflow.indexOf("\n  dev:");
  const recoveryStart = workflow.indexOf("\n  recovery:");
  const qaStart = workflow.indexOf("\n  qa:", recoveryStart);
  const dev = workflow.slice(devStart, recoveryStart);
  const recovery = workflow.slice(recoveryStart, qaStart);
  assert.match(dev, /buildAgentUnifiedPatch\(candidate\.edits, allowed/);
  assert.match(dev, /one to forty structured edits/);
  assert.match(dev, /exact-source validation/);
  assert.match(recovery, /buildAgentUnifiedPatch\(candidate\.edits, allowed/);
  assert.match(recovery, /validateUnifiedPatch\(built\.patch, allowed\)/);
  assert.match(recovery, /validateAppliedPaths/);
  assert.match(dev, /chooseAlternateProvider\("developer", routed\.provider\)/);
  assert.match(recovery, /chooseAlternateProvider\("recovery", routed\.provider\)/);
  assert.match(dev, /No independent alternate provider is configured/);
  assert.match(kernel, /exactly once/);
  assert.match(kernel, /Deterministic Git patch paths do not match/);
});
test("DEV and Recovery validate applied changed files as non-empty allowlist subsets", async () => {
  const workflow = await readWorkflow();
  const devStart = workflow.indexOf("\n  dev:");
  const recoveryStart = workflow.indexOf("\n  recovery:");
  const qaStart = workflow.indexOf("\n  qa:", recoveryStart);
  const dev = workflow.slice(devStart, recoveryStart);
  const recovery = workflow.slice(recoveryStart, qaStart);
  const applyStart = workflow.indexOf("      - name: Validate allowlist and apply patch in clean environment", devStart);
  const pushStart = workflow.indexOf("      - name: Commit and push Issue branch", applyStart);
  const apply = workflow.slice(applyStart, pushStart);
  assert.match(dev, /buildAgentUnifiedPatch\(candidate\.edits, allowed/);
  assert.match(apply, /Applied file list is empty, differs from declared patch paths, or is outside PM allowlist/);
  assert.match(recovery, /changedPaths: \[\.\.\.trackedChanged, \.\.\.untracked\]/);
  assert.match(recovery, /patchPaths: patchInfo\.paths/);
  assert.match(recovery, /allowedPaths: allowed/);
  assert.match(recovery, /invalidFileTypes/);
  assert.match(recovery, /git", \["add", "--", \.\.\.changed\]/);
});
test("DEV and Peer Consultation bound source context across large allowlists", async () => {
  const workflow = await readWorkflow();
  const devStart = workflow.indexOf("\n  dev:");
  const peerStart = workflow.indexOf("\n  peer-consultation:", devStart);
  const recoveryStart = workflow.indexOf("\n  recovery:", peerStart);
  assert.ok(devStart >= 0 && peerStart > devStart && recoveryStart > peerStart);
  const dev = workflow.slice(devStart, peerStart);
  const peer = workflow.slice(peerStart, recoveryStart);
  assert.ok(dev.includes("buildAgentSourceContext(file, current, taskText, perFileBudget)"));
  assert.match(dev, /sourceBudget = 24000/);
  assert.match(dev, /MAX_AGENT_REQUEST_CHARS = 48000/);
  assert.match(dev, /assertRequestBudget\(userPrompt\)/);
  assert.ok(peer.includes("stat.size > 250000"));
  assert.ok(peer.includes("Math.floor(10000 / plan.files_to_change.length)"));
  assert.ok(peer.includes("const ranked = lines.map"));
});

test("Recovery bounds source context and total model request size", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  recovery:");
  const end = workflow.indexOf("\n  qa:", start);
  assert.ok(start >= 0 && end > start);
  const recovery = workflow.slice(start, end);
  assert.ok(recovery.includes("buildAgentSourceContext(file, current, taskText, perFileBudget)"));
  assert.match(recovery, /sourceBudget = 24000/);
  assert.match(recovery, /MAX_AGENT_REQUEST_CHARS = 48000/);
  assert.match(recovery, /assertRequestBudget\(userPrompt\)/);
  assert.match(recovery, /issueContext.*slice\(0, 5000\)/);
  assert.match(recovery, /specialistContext.*slice\(0, 3000\)/);
  assert.match(recovery, /peerContext.*slice\(0, 3000\)/);
  assert.match(recovery, /buildFreshSourceContext\(\)/);
});
test("Recovery validates unified diff headers and stores diagnostics in the workspace", async () => {
  const workflow = await readWorkflow();
  const helper = await readFile(new URL("./recovery-patch-validation.mjs", import.meta.url), "utf8");
  const start = workflow.indexOf("\n  recovery:");
  const end = workflow.indexOf("\n  qa:", start);
  assert.ok(start >= 0 && end > start);
  const recovery = workflow.slice(start, end);
  assert.match(recovery, /validateUnifiedPatch/);
  assert.match(helper, /diff --git/);
  assert.match(helper, /@@/);
  assert.ok(recovery.includes(".agent-recovery-diagnostics/recovery.patch"));
  assert.ok(recovery.includes(".agent-recovery-diagnostics/recovery-result.json"));
  assert.ok(recovery.includes(".agent-recovery-diagnostics/applied-files.json"));
  assert.match(recovery, /agent-recovery-diagnostics/);
  assert.match(recovery, /retention-days: 30/);
});

test("Recovery rebuilds source context and retries one rejected structured edit before failing closed", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  recovery:");
  const end = workflow.indexOf("\n  qa:", start);
  assert.ok(start >= 0 && end > start);
  const recovery = workflow.slice(start, end);
  assert.match(recovery, /STRUCTURED EDIT REGENERATION REQUIRED/);
  assert.match(recovery, /git", \["apply", "--check", "--recount"/);
  assert.match(recovery, /preferredProvider/);
  assert.match(recovery, /buildFreshSourceContext/);
  assert.match(recovery, /FRESH SOURCE CONTEXT/);
  assert.match(recovery, /assertSourceRevisionUnchanged/);
  assert.match(recovery, /agent-recovery-diagnostics/);
  assert.ok(recovery.includes("if: always()"));
  assert.match(recovery, /retention-days: 30/);
});
test("Architect does not block a regression plan merely because the requested test assertion is new", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  architect:");
  const end = workflow.indexOf("\n  dev:", start);
  assert.ok(start >= 0 && end > start);
  const architect = workflow.slice(start, end);
  assert.match(architect, /do NOT block merely because a requested regression assertion or test case is currently missing/);
  assert.match(architect, /Missing requested assertions are expected/);
  assert.match(architect, /relevant test harness/);
  assert.ok(architect.includes("required export/component/request path is absent"));
});

test("Architect source excerpts prioritize concrete implementation and metadata lines", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  architect:");
  const end = workflow.indexOf("\n  dev:", start);
  assert.ok(start >= 0 && end > start);
  const architect = workflow.slice(start, end);
  assert.match(architect, /priorityPattern/);
  assert.match(architect, /speechMetadata/);
  assert.match(architect, /deliveryStyle/);
  assert.match(architect, /slice\(0,36\)/);
  assert.match(architect, /slice\(0,3500\)/);
  assert.match(architect, /slice\(0,10000\)/);
});

test("workflow stages do not retry Groq after the shared router already exhausted providers", async () => {
  const workflow = await readWorkflow();
  assert.match(workflow, /callAgentPayload/);
  assert.doesNotMatch(workflow, /Gemini (?:PM|Architect|DEV|Debugger|Release) failed; Groq fallback/);
  assert.match(workflow, /Agent provider routing exhausted after configured provider attempts/);
  assert.ok(workflow.includes("Gemini PM returned invalid JSON/schema; retrying with Groq"));
  assert.ok(workflow.includes("Gemini Architect returned invalid JSON/schema; retrying with Groq"));
});

test("owner-created app-issue tickets and explicit owner labels start the Agent Team", async () => {
  const workflow = await readWorkflow();
  const dispatcher = await readFile(new URL("./agent-queue-dispatcher.mjs", import.meta.url), "utf8");
  assert.ok(workflow.includes("types: [opened, labeled]"));
  assert.ok(workflow.includes("github.actor == github.repository_owner"));
  assert.ok(dispatcher.includes('eventName === "issues"'));
  assert.ok(dispatcher.includes('action === "opened"'));
  assert.ok(dispatcher.includes('issue.title.startsWith("app-issue-")'));
  assert.ok(dispatcher.includes('action === "labeled"'));
  assert.ok(dispatcher.includes('"agent:run", "agent-task"'));
  assert.ok(dispatcher.includes('getIssue(mode.issueNumber, context.repository)'));
  assert.ok(dispatcher.includes("isQueueTaskIssue(issue)"));
});


test("DEV failure evidence is persisted even when an earlier DEV step fails", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  dev:");
  const end = workflow.indexOf("\n  peer-consultation:", start);
  assert.ok(start >= 0 && end > start);
  const dev = workflow.slice(start, end);
  assert.match(dev, /Persist DEV failure evidence for peer consultation[\s\S]*?if: \$\{\{ always\(\) && steps\.outcome\.outputs\.dev_failed == 'true' \}\}/);
  assert.match(dev, /if: \$\{\{ always\(\) && steps\.outcome\.outputs\.dev_failed == 'true' \}\}[\s\S]*?name: agent-dev-failure/);
  assert.match(dev, /if: always\(\)[\s\S]*?name: agent-dev-summary/);
});

test("peer consultation is advisory and cannot block the bounded Recovery path", async () => {
  const workflow = await readWorkflow();
  const peerStart = workflow.indexOf("  peer-consultation:");
  const recoveryStart = workflow.indexOf("  recovery:", peerStart);
  const peer = workflow.slice(peerStart, recoveryStart);
  const recovery = workflow.slice(recoveryStart, workflow.indexOf("  qa:", recoveryStart));
  assert.match(peer, /continue-on-error:\s*true/);
  assert.match(recovery, /needs:\s*\[prepare, pm, architect, dev, peer-consultation\]/);
  assert.match(recovery, /if:\s*\$\{\{\s*always\(\)/);
  assert.match(recovery, /agent-peer-consultation/);
});


function assertArtifactUploadPolicy(workflow) {
  const marker = "- uses: actions/upload-artifact@v4";
  const markerLine = workflow.match(/^[ \t]*- uses: actions\/upload-artifact@v4$/m)?.[0];
  assert.ok(markerLine, "at least one artifact upload step is required");
  const stepIndent = markerLine.match(/^[ \t]*/)[0];
  const optionIndent = stepIndent + "    ";
  const nextStep = new RegExp("\\n" + stepIndent + "- ");
  const overwritePattern = new RegExp("\\n" + optionIndent + "overwrite: true(?:\\r?\\n|$)");
  const retentionPattern = new RegExp("\\n" + optionIndent + "retention-days: 30(?:\\r?\\n|$)");
  const uploads = workflow.split(marker).slice(1);
  assert.ok(uploads.length >= 7, "expected all stage checkpoint artifacts to remain available");

  for (const [index, upload] of uploads.entries()) {
    // Stop at the next sibling step using the upload action's actual YAML indentation.
    const step = upload.split(nextStep, 1)[0];
    assert.match(step, overwritePattern,
      "upload step " + (index + 1) + " must replace same-name artifacts on rerun");
    assert.match(step, retentionPattern,
      "upload step " + (index + 1) + " must retain checkpoints for 30 days");
  }
}

test("Agent Team artifacts support safe failed-job reruns for the free-tier reset window", async () => {
  assertArtifactUploadPolicy((await readWorkflow()).replace(/actions\/upload-artifact@[0-9a-f]{40}(?: # v4)?/g, "actions/upload-artifact@v4"));
});

test("artifact policy rejects a single misconfigured upload step", async () => {
  const workflow = (await readWorkflow()).replace(/actions\/upload-artifact@[0-9a-f]{40}(?: # v4)?/g, "actions/upload-artifact@v4");
  const missingRetention = workflow.replace(
    /(^([ \t]*)- uses: actions\/upload-artifact@v4[\s\S]*?^\2    )retention-days: 30/m,
    "$1retention-days: 2",
  );
  assert.notEqual(missingRetention, workflow, "fixture must modify one upload step");
  assert.throws(
    () => assertArtifactUploadPolicy(missingRetention),
    /upload step 1 must retain checkpoints for 30 days/,
  );

  const missingOverwrite = workflow.replace(
    /(^([ \t]*)- uses: actions\/upload-artifact@v4[\s\S]*?^\2    )overwrite: true/m,
    "$1overwrite: false",
  );
  assert.notEqual(missingOverwrite, workflow, "fixture must modify one upload step");
  assert.throws(
    () => assertArtifactUploadPolicy(missingOverwrite),
    /upload step 1 must replace same-name artifacts on rerun/,
  );
});

test("Agent Team publishes exact failed-job resume instructions", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  resume-guidance:");
  assert.ok(start >= 0, "resume guidance job is required");
  const job = workflow.slice(start);
  assert.ok(job.includes("needs: [pm, architect, dev, peer-consultation, recovery, qa, security-gate, debugger, release]"));
  assert.match(job, /Re-run failed jobs/);
  assert.match(job, /Re-run all jobs/);
  assert.match(job, /30 days/);
  assert.match(job, /does not merge or deploy/);
});

test("Debugger persists each accepted repair before requesting the next model response", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  debugger:");
  const end = workflow.indexOf("\n  release:", start);
  assert.ok(start >= 0 && end > start);
  const debuggerJob = workflow.slice(start, end);
  const apply = debuggerJob.indexOf('execFileSync("git",["apply","--recount","--check","/tmp/repair.patch"]');
  const commit = debuggerJob.indexOf('fix: checkpoint debugger attempt');
  const push = debuggerJob.indexOf('execFileSync("git",["push","--force-with-lease","origin","HEAD"]');
  assert.ok(apply >= 0 && commit > apply && push > commit);
  assert.match(debuggerJob, /resume from committed repair checkpoints/);
  assert.doesNotMatch(debuggerJob, /Debugger produced no staged changes after a reported repair/);
});

test("Agent Team verifies no-change outcomes, runs QA and Security, and skips empty release PRs", async () => {
  const workflow = await readWorkflow();
  const kernel = await readKernel();
  assert.match(kernel, /export function validateAgentNoChangeEvidence/);
  assert.match(workflow, /no_change \(boolean\)/);
  assert.match(workflow, /evidence \(object\)/);
  assert.match(workflow, /file_audits/);
  assert.match(workflow, /validateDeveloperEvidence/);
  assert.match(workflow, /validateAgentNoChangeEvidence/);
  assert.match(workflow, /No-change result is missing validated DEV evidence/);
  assert.match(workflow, /DEV accepted evidence-backed no-change result/);
  assert.match(workflow, /dev_no_change: \$\{\{ steps\.outcome\.outputs\.dev_no_change \}\}/);
  assert.match(workflow, /DEV_NO_CHANGE: \$\{\{ needs\.dev\.outputs\.dev_no_change \}\}/);
  assert.match(workflow, /if \(noChange\)/);
  assert.match(workflow, /No-change checkpoint unexpectedly contains a diff/);
  assert.match(workflow, /git ls-remote --exit-code --heads origin "\$BRANCH"/);
  assert.match(workflow, /git fetch origin "refs\/heads\/\$BRANCH:refs\/remotes\/origin\/\$BRANCH"/);
  assert.match(workflow, /git push origin "\$BRANCH"/);
  assert.ok(workflow.includes('git push --force-with-lease="refs/heads/$BRANCH:$(git rev-parse "origin/$BRANCH")" origin "$BRANCH"'));
  assert.ok(workflow.includes('git push origin "$BRANCH"'));
  assert.ok(!workflow.includes('git push --force origin "$BRANCH"'));
  assert.match(workflow, /needs\.dev\.outputs\.dev_no_change != 'true' \|\| needs\.debugger\.outputs\.repaired == 'true'/);
  assert.match(workflow, /DEV_NO_CHANGE/);
});

test("DEV emits an actionable structured-edit schema and exact-source validation contract", async () => {
  const workflow = await readWorkflow();
  const kernel = await readKernel();
  assert.match(kernel, /typeof validation === "string"/);
  assert.match(kernel, /validation\.trim\(\)\.slice\(0, 180\)/);
  assert.match(workflow, /keys edits \(array\), summary \(non-empty string\), no_change \(boolean\), and evidence \(object\)/);
  assert.match(workflow, /evidence must be \{schema_version:1,file_audits:\[\.\.\.\]\}/);
  assert.match(workflow, /find value must be copied verbatim/);
  assert.match(workflow, /constructs the Git patch itself/);
  assert.match(workflow, /Every acceptance criterion must appear exactly once across criterion_checks/);
  assert.match(workflow, /test_quote \(an exact verbatim quote from that test file\)/);
  assert.match(workflow, /If uncertain, do not claim no_change/);
});
test("PM, Architect, DEV, Peer, Security and Debugger share the repo-wide safe path policy", async () => {
  const workflow = await readFile(new URL("../workflows/ai-agent-team.yml", import.meta.url), "utf8");
  const policyImport = 'import { isAllowedAgentPath } from "./.github/agents/agent-file-policy.mjs";';
  assert.ok(workflow.split(policyImport).length - 1 >= 6);
  assert.match(workflow, /\.filter\(isAllowedAgentPath\)/);
  assert.match(workflow, /treeLines\.filter\(isAllowedAgentPath\)/);
  assert.match(workflow, /plan\.files_to_change\.some\(\(file\) => !isAllowedAgentPath\(file\)\)/);
  assert.match(workflow, /changed\.some\(p=>!allowed\.has\(p\)\|\|!isAllowedAgentPath\(p\)\)/);
  assert.equal(workflow.includes('.startsWith("src/")'), false);
});


test("PM accepts a valid owner task contract before invoking any model provider", async () => {
  const workflow = await readFile(new URL("../workflows/ai-agent-team.yml", import.meta.url), "utf8");
  const prepareStart = workflow.indexOf("\n  prepare:");
  const pmStart = workflow.indexOf("\n  pm:");
  const architectStart = workflow.indexOf("\n  architect:", pmStart);
  const prepare = workflow.slice(prepareStart, pmStart);
  const pm = workflow.slice(pmStart, architectStart);
  const contract = pm.indexOf("const deterministicPlan = buildDeterministicPlan");
  const providerRequest = pm.indexOf("async function request");
  assert.ok(contract >= 0);
  assert.ok(providerRequest > contract);
  assert.match(pm, /process\.exit\(0\)/);
  assert.match(pm, /REPOSITORY_OWNER/);
  assert.match(pm, /needs: \[prepare\]/);
  assert.match(prepare, /github\.actor == github\.repository_owner/);
  assert.match(prepare, /github\.ref == 'refs\/heads\/main'/);
});

test("Architect uses deterministic evidence and bypasses providers for owner contracts", async () => {
  const workflow = await readFile(new URL("../workflows/ai-agent-team.yml", import.meta.url), "utf8");
  const architectStart = workflow.indexOf("\n  architect:");
  const devStart = workflow.indexOf("\n  dev:", architectStart);
  const architect = workflow.slice(architectStart, devStart);
  const deterministic = architect.indexOf('if (plan.planning_mode === "owner-explicit-contract")');
  const providerRequest = architect.indexOf("async function req");
  assert.ok(deterministic >= 0);
  assert.ok(providerRequest > deterministic);
  assert.match(architect, /validateDeterministicArchitecture/);
  assert.match(architect, /reviewFiles\.map/);
  assert.match(architect, /no model provider was called/);
});

test("deterministic specialist routing is published and supplied to execution roles", async () => {
  const workflow = await readFile(new URL("../workflows/ai-agent-team.yml", import.meta.url), "utf8");
  assert.match(workflow, /node \.github\/agents\/specialist-router\.mjs plan\.json specialist-routing\.json/);
  assert.match(workflow, /name: agent-specialists/);
  assert.match(workflow, /ROUTED SPECIALISTS \(advisory perspectives only\)/);
  assert.ok((workflow.match(/name: agent-specialists/g) || []).length >= 7);
  const router = await readFile(new URL("./specialist-router.mjs", import.meta.url), "utf8");
  assert.match(router, /provider_required: false/);
  const releaseStart = workflow.indexOf("\n  release:");
  const release = workflow.slice(releaseStart);
  assert.match(release, /name: agent-architecture/);
  assert.match(release, /architecture\.requires_owner_review/);
  assert.match(release, /Owner review required/);
});

test("Agent Team workflow avoids regex, schema, patch-newline and Release scan regressions", async () => {
  const workflow = await readWorkflow();
  const peerStart = workflow.indexOf("\n  peer-consultation:");
  const recoveryStart = workflow.indexOf("\n  recovery:", peerStart);
  const peer = workflow.slice(peerStart, recoveryStart);
  assert.ok(!peer.includes("split(/\\\\r?\\\\n/)"));
  assert.ok(!peer.includes('join("\\\\n")'));

  const debuggerStart = workflow.indexOf("\n  debugger:");
  const releaseStart = workflow.indexOf("\n  release:", debuggerStart);
  const debuggerJob = workflow.slice(debuggerStart, releaseStart);
  const release = workflow.slice(releaseStart);
  assert.ok(debuggerJob.includes('typeof value.reason==="string"'));
  assert.ok(debuggerJob.includes("previous_apply_error"));
  assert.ok(release.includes("scanAddedLines(diff)"));
  assert.ok(release.includes('fs.existsSync("architecture.json")'));
  assert.doesNotMatch(workflow, /node-version:\s*24\.24\.0/);
});



test("DEV excludes only downloaded control artifacts from untracked source changes", async () => {
  const workflow = await readWorkflow();
  const applyStart = workflow.indexOf("name: Validate allowlist and apply patch in clean environment");
  const commitStart = workflow.indexOf("name: Commit and push Issue branch", applyStart);
  assert.ok(applyStart >= 0 && commitStart > applyStart);
  const apply = workflow.slice(applyStart, commitStart);
  assert.ok(apply.includes('const generatedControlFiles=new Set(["plan.json","specialist-routing.json"]);'));
  assert.ok(apply.includes('.filter((file)=>Boolean(file)&&!generatedControlFiles.has(file))'));
  assert.ok(apply.includes('const changed=[...new Set([...trackedChanged,...untracked])].sort()'));
});

test("queue context artifact upload explicitly includes hidden files", async () => {
  const workflow = await readWorkflow();
  const uploadStart = workflow.indexOf("name: Upload verified queue context");
  assert.ok(uploadStart >= 0);
  const upload = workflow.slice(uploadStart, uploadStart + 900);
  assert.ok(upload.includes("path: .agent-queue-context/"));
  assert.ok(upload.includes("include-hidden-files: true"));
});


test("queue prepare recovers stale tasks before claim and reports dependency diagnostics when no task is ready", async () => {
  const workflow = await readWorkflow();
  const dispatcher = await readFile(new URL("./agent-queue-dispatcher.mjs", import.meta.url), "utf8");
  const prepareStart = dispatcher.indexOf("async function prepareQueueTask(context)");
  const claimStart = dispatcher.indexOf('runNode("task-queue.mjs", ["claim"])', prepareStart);
  const recoveryStart = dispatcher.indexOf('runNode("task-queue.mjs", ["recover-stale"])', prepareStart);
  const diagnosticStart = dispatcher.indexOf('runNode("task-queue.mjs", ["diagnose"])', prepareStart);
  assert.ok(prepareStart >= 0 && recoveryStart > prepareStart && claimStart > recoveryStart);
  assert.ok(diagnosticStart > claimStart);
  assert.ok(dispatcher.includes('diagnostics.summary'));
  assert.ok(dispatcher.includes('candidate.id + " (" + candidate.status + ")'));
  assert.ok(workflow.includes("node .github/agents/agent-queue-dispatcher.mjs prepare"));
});

test("scheduled queue documentation matches the six-hour UTC workflow schedule", async () => {
  const workflow = await readWorkflow();
  const documentation = await readFile(new URL("./README.md", import.meta.url), "utf8");
  assert.ok(workflow.includes('cron: "0 */6 * * *"'));
  assert.match(documentation, /every six hours at 00:00, 06:00, 12:00 and 18:00 UTC/);
  assert.doesNotMatch(documentation, /00:47 UTC/);
});

test("QA rejects missing, blank and malformed TEST_STATUS before numeric conversion", async () => {
  const workflow = await readWorkflow();
  const qaStart = workflow.indexOf("\n  qa:");
  const securityStart = workflow.indexOf("\n  security-gate:", qaStart);
  const qa = workflow.slice(qaStart, securityStart);
  assert.ok(qa.includes('typeof process.env.TEST_STATUS !== "string"'));
  assert.ok(qa.indexOf("typeof process.env.TEST_STATUS") < qa.indexOf("Number(process.env.TEST_STATUS)"));
  assert.ok(qa.includes("non-empty, non-negative integer exit code"));
});

test("Security Gate installs the locked parser dependency before importing evidence enforcement", async () => {
  const workflow = await readWorkflow();
  const start = workflow.indexOf("\n  security-gate:");
  const end = workflow.indexOf("\n  debugger:", start);
  const gate = workflow.slice(start, end);
  const install = gate.indexOf("bun install --frozen-lockfile --ignore-scripts");
  const evidenceImport = gate.indexOf("agent-evidence-enforcement.mjs");
  assert.ok(install >= 0);
  assert.ok(evidenceImport > install, "Security Gate must install TypeScript before importing the AST-backed evidence validator.");
  assert.match(gate, /uses: oven-sh\/setup-bun@[0-9a-f]{40}/);
});
