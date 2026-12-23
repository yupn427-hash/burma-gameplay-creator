import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter as pathDelimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isQueueTaskIssue, resolveExecutionMode } from "./agent-queue-dispatcher.mjs";

const base = {
  actor: "yupn427-hash",
  repositoryOwner: "yupn427-hash",
  ref: "refs/heads/main",
};

test("routes owner schedule and blank manual dispatch to the durable queue", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "schedule",
    event: {},
  }), {
    authorized: true,
    mode: "queue",
    issueNumber: null,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "workflow_dispatch",
    inputIssueNumber: "",
    event: {},
  }), {
    authorized: true,
    mode: "queue",
    issueNumber: null,
  });
});

test("routes owner manual dispatch with a valid issue number to direct execution", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "workflow_dispatch",
    inputIssueNumber: "527",
    event: {},
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 527,
  });
});

test("preserves owner-created app issue and explicit agent-label triggers", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: { number: 503, title: "app-issue-503-friendly-creator-style-separation" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 503,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: {
        number: 504,
        title: "[App Task] Improve mobile layout",
        body: "<!-- ai-agent-task -->\n<!-- app-agent-task-user:u1 -->\n\nImprove mobile layout",
      },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 504,
  });
  assert.equal(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: {
        number: 505,
        title: "[App Task] Unmarked issue",
        body: "No task marker present",
      },
    },
  }).authorized, false);
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent:run" },
      issue: { number: 528, title: "Provider fallback" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 528,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent-task" },
      issue: { number: 521, title: "Provider-free maintenance" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 521,
  });
});

test("queue task issues cannot bypass same-run context verification through direct issue triggers", () => {
  const issue = {
    number: 42,
    title: "Agent Task: queue-task-alpha — Queue health",
    body: "<!-- ai-agent-task -->\\n<!-- queue-task-id: queue-task-alpha -->\\nTask details.",
  };
  assert.equal(isQueueTaskIssue(issue), true);
  const result = resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent:run" },
      issue,
    },
  });
  assert.equal(result.authorized, false);
  assert.match(result.reason, /verified same-run queue handoff/);
});


async function runManualDispatch(issue) {
  const directory = await mkdtemp(join(tmpdir(), "agent-manual-dispatch-test-"));
  try {
    const binDirectory = join(directory, "bin");
    await mkdir(binDirectory);
    const issuePath = join(directory, "issue.json");
    const eventPath = join(directory, "event.json");
    const outputPath = join(directory, "github-output.txt");
    const summaryPath = join(directory, "github-summary.txt");
    const ghPath = join(binDirectory, "gh");
    await writeFile(issuePath, JSON.stringify(issue), "utf8");
    await writeFile(eventPath, "{}\n", "utf8");
    await writeFile(ghPath, [
      "#!/bin/sh",
      'if [ "$1" = "api" ]; then',
      '  cat "$AGENT_TEST_ISSUE_JSON"',
      "  exit 0",
      "fi",
      'echo "Unexpected gh command: $*" >&2',
      "exit 2",
      "",
    ].join("\n"), "utf8");
    execFileSync("chmod", ["+x", ghPath]);
    execFileSync(process.execPath, [
      fileURLToPath(new URL("./agent-queue-dispatcher.mjs", import.meta.url)),
      "prepare",
    ], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: binDirectory + pathDelimiter + process.env.PATH,
        AGENT_TEST_ISSUE_JSON: issuePath,
        GH_TOKEN: "test-token",
        GITHUB_REPOSITORY: "yupn427-hash/burma-gameplay-creator",
        GITHUB_RUN_ID: "900001",
        GITHUB_ACTOR: "yupn427-hash",
        GITHUB_REF: "refs/heads/main",
        GITHUB_EVENT_NAME: "workflow_dispatch",
        GITHUB_EVENT_PATH: eventPath,
        INPUT_ISSUE_NUMBER: String(issue.number),
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
      },
    });
    return {
      output: await readFile(outputPath, "utf8"),
      summary: await readFile(summaryPath, "utf8"),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("manual dispatch rejects queue-created issues before authorizing direct execution", async () => {
  const result = await runManualDispatch({
    number: 571,
    state: "open",
    title: "Agent Task: queue-task-alpha — Queue health",
    body: "<!-- ai-agent-task -->\\n<!-- queue-task-id: queue-task-alpha -->\\nTask details.",
  });
  assert.match(result.output, /^authorized=false$/m);
  assert.match(result.output, /^queue_mode=false$/m);
  assert.match(result.output, /^issue_number=$/m);
  assert.match(result.summary, /Manual direct execution was rejected/);
});

test("manual dispatch keeps ordinary open non-queue issues eligible for direct execution", async () => {
  const result = await runManualDispatch({
    number: 572,
    state: "open",
    title: "Ordinary owner-approved task",
    body: "A normal issue without a queue task marker.",
  });
  assert.match(result.output, /^authorized=true$/m);
  assert.match(result.output, /^queue_mode=false$/m);
  assert.match(result.output, /^issue_number=572$/m);
  assert.match(result.summary, /Owner-authorized direct issue execution for issue #572/);
});

test("fails closed for non-owner, non-main, unsupported or malformed triggers", () => {
  const invalid = [
    { ...base, actor: "untrusted-user", eventName: "schedule" },
    { ...base, ref: "refs/heads/feature", eventName: "schedule" },
    { ...base, eventName: "workflow_dispatch", inputIssueNumber: "0" },
    { ...base, eventName: "workflow_dispatch", inputIssueNumber: "not-a-number" },
    { ...base, eventName: "issues", event: { action: "opened", issue: { number: 10, title: "ordinary issue" } } },
    { ...base, eventName: "issues", event: { action: "labeled", label: { name: "bug" }, issue: { number: 10 } } },
    { ...base, eventName: "issues", event: { action: "labeled", label: { name: "agent:run" }, issue: { number: 10, state: "closed" } } },
    { ...base, eventName: "pull_request", event: {} },
  ];
  for (const input of invalid) {
    assert.equal(resolveExecutionMode({ ...input, event: input.event || {} }).authorized, false);
  }
});
