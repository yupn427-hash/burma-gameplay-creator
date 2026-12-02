import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { findTaskIssueUrl } from "./task-issue-link.mjs";

test("finds an issue only by the exact queue-task-id marker", () => {
  const issues = [
    { number: 1, url: "https://github.com/acme/repo/issues/1", body: "<!-- queue-task-id: task-1 -->\nbody" },
    { number: 2, url: "https://github.com/acme/repo/issues/2", body: "<!-- queue-task-id: task-10 -->\nbody" }
  ];
  assert.equal(findTaskIssueUrl(issues, "task-1"), "https://github.com/acme/repo/issues/1");
  assert.equal(findTaskIssueUrl(issues, "task-10"), "https://github.com/acme/repo/issues/2");
  assert.equal(findTaskIssueUrl(issues, "task"), "");
  assert.equal(findTaskIssueUrl(issues, "task-1x"), "");
});

test("returns empty for missing ids, non-array input, and missing bodies", () => {
  assert.equal(findTaskIssueUrl([], "task-1"), "");
  assert.equal(findTaskIssueUrl(null, "task-1"), "");
  assert.equal(findTaskIssueUrl([{ url: "x" }], "task-1"), "");
  assert.equal(findTaskIssueUrl([{ url: "x", body: null }], "task-1"), "");
  assert.equal(findTaskIssueUrl([{ url: "x", body: "<!-- queue-task-id: task-1 -->" }], ""), "");
});

test("CLI reads issue JSON from stdin and prints the matching URL", () => {
  const issues = [
    { url: "https://github.com/acme/repo/issues/7", body: "<!-- queue-task-id: task-7 -->" }
  ];
  const output = execFileSync(process.execPath, [".github/agents/task-issue-link.mjs", "task-7"], {
    input: JSON.stringify(issues),
    encoding: "utf8"
  });
  assert.equal(output.trim(), "https://github.com/acme/repo/issues/7");
});
