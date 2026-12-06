import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { findTaskIssueUrl, parseProjectedTaskIssues } from "./task-issue-link.mjs";

const bot = { login: "github-actions[bot]", type: "Bot" };
const trustedIssue = (number, taskId) => ({
  number,
  url: "https://api.github.com/repos/acme/repo/issues/" + number,
  html_url: "https://github.com/acme/repo/issues/" + number,
  user: bot,
  body: "<!-- queue-task-id: " + taskId + " -->\nbody",
});

test("finds a bot-created regular issue only by the exact queue-task-id marker", () => {
  const issues = [
    trustedIssue(1, "task-1"),
    trustedIssue(2, "task-10"),
  ];
  assert.equal(findTaskIssueUrl(issues, "task-1"), "https://github.com/acme/repo/issues/1");
  assert.equal(findTaskIssueUrl(issues, "task-10"), "https://github.com/acme/repo/issues/2");
  assert.equal(findTaskIssueUrl(issues, "task"), "");
  assert.equal(findTaskIssueUrl(issues, "task-1x"), "");
});

test("does not reuse user-authored issues, non-Bot accounts, or pull requests", () => {
  const marker = "<!-- queue-task-id: task-1 -->";
  const issues = [
    { ...trustedIssue(1, "task-1"), user: { login: "attacker", type: "User" } },
    { ...trustedIssue(2, "task-1"), user: { login: "github-actions[bot]", type: "User" } },
    { ...trustedIssue(3, "task-1"), pull_request: { url: "https://api.github.com/repos/acme/repo/pulls/3" } },
    { ...trustedIssue(4, "task-1"), body: marker, url: "https://example.com/forged" },
  ];
  assert.equal(findTaskIssueUrl(issues, "task-1"), "");
});

test("returns empty for missing ids, non-array input, and missing bodies", () => {
  assert.equal(findTaskIssueUrl([], "task-1"), "");
  assert.equal(findTaskIssueUrl(null, "task-1"), "");
  assert.equal(findTaskIssueUrl([{ url: "x" }], "task-1"), "");
  assert.equal(findTaskIssueUrl([{ ...trustedIssue(5, "task-1"), body: null }], "task-1"), "");
  assert.equal(findTaskIssueUrl([trustedIssue(6, "task-1")], ""), "");
});

test("CLI reads issue JSON from stdin and prints the matching URL", () => {
  const issues = [trustedIssue(7, "task-7")];
  const output = execFileSync(process.execPath, [".github/agents/task-issue-link.mjs", "task-7"], {
    input: JSON.stringify(issues),
    encoding: "utf8"
  });
  assert.equal(output.trim(), "https://github.com/acme/repo/issues/7");
});

test("parses projected newline-delimited issue metadata without full GitHub issue payloads", () => {
  const lines = [
    JSON.stringify(trustedIssue(11, "task-11")),
    JSON.stringify(trustedIssue(12, "task-12")),
  ].join("\\n");
  assert.deepEqual(parseProjectedTaskIssues(lines).map((issue) => issue.number), [11, 12]);
  assert.deepEqual(parseProjectedTaskIssues(""), []);
  assert.throws(() => parseProjectedTaskIssues("{bad json"), /JSON/);
});
