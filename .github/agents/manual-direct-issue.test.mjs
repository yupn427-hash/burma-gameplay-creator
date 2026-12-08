import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const owner = "yupn427-hash";
const issueNumber = 386;
const runtimeSha = "d3e1782f020455872bb62cc8dad3469ee88012cf";
const oldSha = "4494de763e7885e11e750f7cf2e7bcdb67b212a1";
const taskId = "dispatcher-issue-386";
const body = [
  "<!-- ai-agent-task -->",
  "",
  "Task: Phase 8 Validation - Attempt 2",
  "",
  "Validate the Phase 8 bug fix from PR #382 using Exact SHA runtime mode.",
  "",
  "- Runtime SHA: " + oldSha,
  "- PR to validate: #382 (phase-8-dispatcher-e2e branch)",
  "- Do NOT merge PR #382. This is validation only.",
  "- Run the Phase 8 Dispatcher E2E flow using the Exact SHA runtime.",
  "- Report PASS / FAIL with logs and run links.",
  "- If FAIL, report the exact error and the step where it failed.",
].join("\n");
const normalizedTask = body
  .split(/\\r?\\n/)
  .filter((line) => line.trim() !== "<!-- ai-agent-task -->")
  .map((line) => line.startsWith("- Runtime SHA: ") ? "- Runtime SHA: " + runtimeSha : line)
  .join("\n")
  .trim();

async function runInlineValidator(issue, task = normalizedTask, sha = runtimeSha) {
  const workflow = await readFile(new URL("../workflows/ai-agent-team.yml", import.meta.url), "utf8");
  const stepStart = workflow.indexOf("- name: Verify Owner-authorized manual Direct Issue (trusted inline validator)");
  assert.notEqual(stepStart, -1, "trusted inline validator step must exist");
  const marker = "          node --input-type=module <<'NODE'\n";
  const scriptStart = workflow.indexOf(marker, stepStart);
  assert.notEqual(scriptStart, -1, "inline Node validator must exist");
  const contentStart = scriptStart + marker.length;
  const scriptEnd = workflow.indexOf("\n          NODE", contentStart);
  assert.notEqual(scriptEnd, -1, "inline Node validator must terminate");
  const script = workflow.slice(contentStart, scriptEnd)
    .split("\n")
    .map((line) => line.replace(/^          /, ""))
    .join("\n");
  const directory = await mkdtemp(join(tmpdir(), "manual-direct-issue-"));
  try {
    const issuePath = join(directory, "manual-direct-issue.json");
    await writeFile(issuePath, JSON.stringify(issue), "utf8");
    const scriptWithFixturePath = script.replace(
      'fs.readFileSync("/tmp/manual-direct-issue.json", "utf8")',
      'fs.readFileSync(process.env.ISSUE_JSON_PATH, "utf8")',
    );
    return spawnSync(process.execPath, ["--input-type=module"], {
      input: scriptWithFixturePath,
      encoding: "utf8",
      env: {
        ...process.env,
        ISSUE_JSON_PATH: issuePath,
        ISSUE_NUMBER: String(issueNumber),
        REPOSITORY_OWNER: owner,
        TASK_ID: taskId,
        TASK: task,
        RUNTIME_SHA: sha,
      },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function makeIssue(overrides = {}) {
  return {
    number: issueNumber,
    state: "open",
    user: { login: owner },
    labels: [{ name: "dispatcher:auto" }],
    body,
    ...overrides,
  };
}

test("inline validator accepts Issue #386 and normalizes its stale Runtime SHA", async () => {
  const result = await runInlineValidator(makeIssue());
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /validated Runtime SHA/);
});

test("inline validator rejects a closed Issue", async () => {
  const result = await runInlineValidator(makeIssue({ state: "closed" }));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Issue must remain open/);
});

test("inline validator rejects an Issue not authored by the repository Owner", async () => {
  const result = await runInlineValidator(makeIssue({ user: { login: "another-user" } }));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not created by the repository Owner/);
});

test("inline validator rejects a missing dispatcher:auto label", async () => {
  const result = await runInlineValidator(makeIssue({ labels: [] }));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing dispatcher:auto/);
});

test("inline validator rejects a missing or duplicated task marker", async () => {
  const missing = await runInlineValidator(makeIssue({ body: body.replace("<!-- ai-agent-task -->", "") }));
  const duplicated = await runInlineValidator(makeIssue({ body: body + "\n<!-- ai-agent-task -->" }));
  assert.notEqual(missing.status, 0);
  assert.notEqual(duplicated.status, 0);
  assert.match(missing.stderr, /exactly one ai-agent-task marker/);
  assert.match(duplicated.stderr, /exactly one ai-agent-task marker/);
});

test("inline validator rejects task text that differs after SHA normalization", async () => {
  const result = await runInlineValidator(makeIssue(), normalizedTask + "\nextra");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Task input must exactly match Issue content/);
});

test("inline validator rejects malformed or duplicated Runtime SHA lines", async () => {
  const malformed = await runInlineValidator(makeIssue({
    body: body.replace(/- Runtime SHA: [0-9a-f]{40}/, "- Runtime SHA: invalid"),
  }));
  const duplicated = await runInlineValidator(makeIssue({ body: body + "\n- Runtime SHA: " + oldSha }));
  const badInputSha = await runInlineValidator(makeIssue(), normalizedTask, "d3e1782");
  assert.notEqual(malformed.status, 0);
  assert.notEqual(duplicated.status, 0);
  assert.notEqual(badInputSha.status, 0);
  assert.match(malformed.stderr, /exactly one Runtime SHA line/);
  assert.match(duplicated.stderr, /exactly one Runtime SHA line/);
  assert.match(badInputSha.stderr, /full lowercase 40-character SHA/);
});
