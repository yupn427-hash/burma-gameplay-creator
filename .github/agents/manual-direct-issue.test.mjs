import test from "node:test";
import assert from "node:assert/strict";
import { validateManualDirectIssue } from "./manual-direct-issue.mjs";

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
const task = body
  .split(/\r?\n/)
  .filter((line) => line.trim() !== "<!-- ai-agent-task -->")
  .map((line) => line.startsWith("- Runtime SHA: ") ? "- Runtime SHA: " + runtimeSha : line)
  .join("\n")
  .trim();

function makeIssue(overrides = {}) {
  return { number: issueNumber, state: "open", user: { login: owner }, labels: [{ name: "dispatcher:auto" }], body, ...overrides };
}

function validate(issue = makeIssue(), overrides = {}) {
  return validateManualDirectIssue({ issue, issueNumber, taskId, task, repositoryOwner: owner, runtimeSha, ...overrides });
}

test("accepts the Owner open Issue and normalizes its stale Runtime SHA", () => {
  const result = validate();
  assert.equal(result.valid, true);
  assert.match(result.normalizedTask, new RegExp(runtimeSha));
  assert.doesNotMatch(result.normalizedTask, new RegExp(oldSha));
});
test("rejects a closed Issue", () => { assert.equal(validate(makeIssue({ state: "closed" })).valid, false); });
test("rejects an Issue not authored by the repository Owner", () => { assert.equal(validate(makeIssue({ user: { login: "another-user" } })).valid, false); });
test("rejects a missing dispatcher:auto label", () => { assert.equal(validate(makeIssue({ labels: [] })).valid, false); });
test("rejects a missing or duplicated task marker", () => {
  assert.equal(validate(makeIssue({ body: body.replace("<!-- ai-agent-task -->", "") })).valid, false);
  assert.equal(validate(makeIssue({ body: body + "\n<!-- ai-agent-task -->" })).valid, false);
});
test("rejects task text that differs from the Issue after SHA normalization", () => { assert.equal(validate(undefined, { task: task + "\nextra" }).valid, false); });
test("rejects malformed runtime SHA and mismatched task identity", () => {
  assert.equal(validate(undefined, { runtimeSha: "d3e1782" }).valid, false);
  assert.equal(validate(undefined, { taskId: "other-task" }).valid, false);
});
test("rejects missing or multiple Runtime SHA lines", () => {
  assert.equal(validate(makeIssue({ body: body.replace(/- Runtime SHA: [0-9a-f]{40}/, "- Runtime SHA: invalid") })).valid, false);
  assert.equal(validate(makeIssue({ body: body + "\n- Runtime SHA: " + oldSha })).valid, false);
});
