import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { restoreQueueCheckpoint, serializeQueueCheckpoint } from "./restore-queue-checkpoint.mjs";
import { packContext } from "./agent-context-artifact.mjs";
import {
  buildQueueAttemptMarker,
  buildQueueIssueBody,
  buildQueueIssueTitle,
  validateQueueIssueHandoff,
  validateQueueIssueIdentity,
} from "./agent-queue-handoff.mjs";

const ROOT = process.cwd();
const AGENTS_DIR = path.join(ROOT, ".github", "agents");
const QUEUE_PATH = path.join(AGENTS_DIR, "tasks.json");
const STATE_PATH = path.join(AGENTS_DIR, "state.json");
const EVIDENCE_DIR = path.join(ROOT, ".maintenance-report");
const EVIDENCE_PATH = path.join(EVIDENCE_DIR, "maintenance-evidence.json");
const ARTIFACT_DIR = path.join(ROOT, ".agent-queue-context");
const CHECKPOINT_ISSUE = 78;
const BOT_LOGIN = "github-actions[bot]";
const MAX_GH_BUFFER = 20 * 1024 * 1024;

function run(command, args, env = process.env) {
  return execFileSync(command, args, {
    cwd: ROOT,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: MAX_GH_BUFFER,
  });
}

function runNode(script, args = [], env = process.env) {
  return run(process.execPath, [path.join(AGENTS_DIR, script), ...args], env);
}

function ghText(args) {
  if (!process.env.GH_TOKEN) throw new Error("GH_TOKEN is required for queue dispatch.");
  return run("gh", args);
}

function ghJson(args) {
  const raw = ghText(["api", ...args]);
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("GitHub API returned invalid JSON for: " + args.join(" "));
  }
}

function flattenPages(value) {
  if (!Array.isArray(value)) throw new Error("GitHub paginated response was not an array.");
  return value.flatMap((item) => Array.isArray(item) ? flattenPages(item) : [item]);
}

function ghPaginatedArray(endpoint) {
  return flattenPages(ghJson(["--paginate", "--slurp", endpoint]));
}

function requiredEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}

function positiveInteger(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(name + " must be a positive safe integer.");
  return number;
}

function writeOutputs(values) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(values).map(([key, value]) => key + "=" + String(value ?? ""));
  fs.appendFileSync(outputPath, lines.join("\n") + "\n", "utf8");
}

function writeSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) fs.appendFileSync(summaryPath, lines.join("\n") + "\n", "utf8");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readEvent() {
  const eventPath = requiredEnv("GITHUB_EVENT_PATH");
  return readJson(eventPath);
}

export function isQueueTaskIssue(issue) {
  return typeof issue?.body === "string" &&
    /<!-- queue-task-id: [a-z0-9][a-z0-9-]{2,63} -->/.test(issue.body);
}

export function isEligibleManualDispatchIssue(issue) {
  return !(issue?.pull_request || issue?.state !== "open" ||
    !String(issue?.title || "").trim() || !String(issue?.body || "").trim() ||
    isQueueTaskIssue(issue));
}

export function resolveExecutionMode({
  eventName,
  actor,
  repositoryOwner,
  ref,
  inputIssueNumber = "",
  event = {},
} = {}) {
  const owner = String(repositoryOwner || "").trim().toLowerCase();
  if (!owner || String(actor || "").trim().toLowerCase() !== owner || ref !== "refs/heads/main") {
    return { authorized: false, mode: "none", reason: "Only the repository owner on main may start Agent Team work." };
  }

  if (eventName === "issues") {
    const action = event.action;
    const issue = event.issue || {};
    if (issue.state && issue.state !== "open") {
      return { authorized: false, mode: "none", reason: "Closed issues cannot start Agent Team execution." };
    }
    if (isQueueTaskIssue(issue)) {
      return { authorized: false, mode: "none", reason: "Queue-created task issues can only run through the verified same-run queue handoff." };
    }
    const openedAppIssue = action === "opened" &&
      typeof issue.title === "string" &&
      (
        issue.title.startsWith("app-issue-") ||
        (issue.title.startsWith("[App Task] ") &&
          typeof issue.body === "string" &&
          issue.body.includes("<!-- ai-agent-task -->"))
      );
    const ownerLabeledIssue = action === "labeled" &&
      ["agent:run", "agent-task"].includes(event.label?.name);
    const issueNumber = Number(issue.number);
    if ((openedAppIssue || ownerLabeledIssue) && Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return { authorized: true, mode: "direct", issueNumber };
    }
    return { authorized: false, mode: "none", reason: "Issue event does not match the owner-approved Agent Team trigger policy." };
  }

  if (eventName === "workflow_dispatch" && String(inputIssueNumber || "").trim()) {
    const issueNumber = Number(inputIssueNumber);
    if (Number.isSafeInteger(issueNumber) && issueNumber > 0) {
      return { authorized: true, mode: "direct", issueNumber };
    }
    return { authorized: false, mode: "none", reason: "Manual issue number must be a positive safe integer." };
  }

  if (eventName === "schedule" ||
      (eventName === "workflow_dispatch" && !String(inputIssueNumber || "").trim())) {
    return { authorized: true, mode: "queue", issueNumber: null };
  }

  return { authorized: false, mode: "none", reason: "Unsupported Agent Team trigger event." };
}

function repositoryContext() {
  const repository = requiredEnv("GITHUB_REPOSITORY");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must use owner/name format.");
  }
  return {
    repository,
    owner: repository.split("/")[0],
    runId: positiveInteger(requiredEnv("GITHUB_RUN_ID"), "GITHUB_RUN_ID"),
  };
}

async function restoreQueue(context) {
  const comments = ghPaginatedArray(
    "repos/" + context.repository + "/issues/" + CHECKPOINT_ISSUE + "/comments?per_page=100",
  );
  return restoreQueueCheckpoint(comments, { root: ROOT });
}

async function collectAndReconcile(context) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const evidence = runNode("collect-maintenance-evidence.mjs");
  const parsedEvidence = JSON.parse(evidence);
  fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(parsedEvidence) + "\n", "utf8");
  runNode("reconcile-agent-queue.mjs", [], {
    ...process.env,
    GITHUB_REPOSITORY: context.repository,
    MAINTENANCE_EVIDENCE_PATH: EVIDENCE_PATH,
  });
}

function queueSnapshot() {
  return {
    queue: readJson(QUEUE_PATH),
    state: readJson(STATE_PATH),
  };
}

function persistCheckpoint(context, { taskId = "", reason = "queue reconciliation" } = {}) {
  const { queue, state } = queueSnapshot();
  const marker = serializeQueueCheckpoint(queue, state);
  const body = [
    "### Agent Team queue checkpoint",
    "",
    "- Workflow run: " + context.runId,
    "- Task: " + (taskId || "none"),
    "- Reason: " + reason,
    "",
    marker,
  ].join("\n");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agent-queue-checkpoint-"));
  const bodyPath = path.join(directory, "checkpoint.md");
  fs.writeFileSync(bodyPath, body, "utf8");
  ghText([
    "issue", "comment", String(CHECKPOINT_ISSUE),
    "--repo", context.repository,
    "--body-file", bodyPath,
  ]);
  fs.rmSync(directory, { recursive: true, force: true });
  return { queue, state };
}

function parseIssueNumber(issueUrl, repository) {
  let parsed;
  try {
    parsed = new URL(String(issueUrl || ""));
  } catch {
    throw new Error("Task issue URL is invalid.");
  }
  const match = parsed.pathname.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9][0-9]*)$/);
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com" ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      !match || match[1] + "/" + match[2] !== repository) {
    throw new Error("Task issue URL must be canonical and belong to the current repository.");
  }
  return Number(match[3]);
}

function getIssue(number, repository) {
  return ghJson(["repos/" + repository + "/issues/" + positiveInteger(number, "issue number")]);
}

function getIssueComments(number, repository) {
  return ghPaginatedArray("repos/" + repository + "/issues/" + positiveInteger(number, "issue number") + "/comments?per_page=100");
}

function findOrCreateIssue(task, repository) {
  const marker = "<!-- queue-task-id: " + task.id + " -->";
  if (task.issue_url) {
    const number = parseIssueNumber(task.issue_url, repository);
    const issue = getIssue(number, repository);
    if (issue.state !== "open" || issue.html_url !== task.issue_url ||
        typeof issue.body !== "string" || issue.body.split(marker).length - 1 !== 1) {
      throw new Error("The task's existing durable issue is closed, mismatched or missing its queue marker.");
    }
    return issue;
  }

  const allIssues = ghPaginatedArray("repos/" + repository + "/issues?state=open&per_page=100");
  const trustedAuthors = new Set([repository.split("/")[0].toLowerCase(), BOT_LOGIN]);
  const matches = allIssues.filter((issue) =>
    !issue.pull_request &&
    issue.state === "open" &&
    trustedAuthors.has(String(issue.user?.login || "").toLowerCase()) &&
    typeof issue.body === "string" &&
    issue.body.split(marker).length - 1 === 1
  );
  if (matches.length > 1) {
    throw new Error("Multiple issues contain the same queue task marker; refusing ambiguous dispatch.");
  }
  if (matches.length === 1) {
    if (matches[0].state !== "open") {
      throw new Error("A previous queue task issue is closed; owner review is required before retry.");
    }
    return matches[0];
  }

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agent-queue-issue-"));
  const bodyPath = path.join(directory, "task.md");
  fs.writeFileSync(bodyPath, buildQueueIssueBody(task), "utf8");
  const output = ghText([
    "issue", "create",
    "--repo", repository,
    "--title", buildQueueIssueTitle(task),
    "--body-file", bodyPath,
  ]).trim();
  fs.rmSync(directory, { recursive: true, force: true });
  const issueNumber = parseIssueNumber(output, repository);
  const issue = getIssue(issueNumber, repository);
  if (issue.state !== "open" || issue.html_url !== output) {
    throw new Error("New queue task issue could not be verified after creation.");
  }
  return issue;
}

function ensureAttemptComment(issueNumber, task, context) {
  const marker = buildQueueAttemptMarker({
    taskId: task.id,
    attemptCount: task.attempt_count,
    runId: context.runId,
  });
  const comments = getIssueComments(issueNumber, context.repository);
  const matching = comments.filter((comment) =>
    comment?.user?.login === BOT_LOGIN &&
    comment?.user?.type === "Bot" &&
    typeof comment.body === "string" &&
    comment.body.split(marker).length - 1 === 1
  );
  if (matching.length > 1) throw new Error("Duplicate trusted attempt marker comments already exist.");
  if (matching.length === 0) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agent-queue-attempt-"));
    const bodyPath = path.join(directory, "attempt.md");
    fs.writeFileSync(bodyPath, [
      marker,
      "",
      "Agent Team attempt " + task.attempt_count + " started in workflow run " + context.runId + ".",
      "The task remains subject to QA, Security, pull-request review and owner-controlled merge/deployment.",
    ].join("\n"), "utf8");
    ghText([
      "issue", "comment", String(issueNumber),
      "--repo", context.repository,
      "--body-file", bodyPath,
    ]);
    fs.rmSync(directory, { recursive: true, force: true });
  }
  return getIssueComments(issueNumber, context.repository);
}

function releaseUnstarted(taskId, runId, reason) {
  runNode("task-queue.mjs", [
    "release-unstarted",
    taskId,
    "run_id=" + runId,
    "reason=" + String(reason || "Queue dispatcher failed before Agent Team execution.").slice(0, 500),
  ]);
}

async function prepareQueueTask(context) {
  await restoreQueue(context);
  await collectAndReconcile(context);

  const recoveryOutput = runNode("task-queue.mjs", ["recover-stale"]);
  let recovery;
  try {
    recovery = JSON.parse(recoveryOutput);
  } catch {
    throw new Error("Stale task recovery command returned invalid JSON.");
  }

  if (process.env.HAS_MODEL_PROVIDER !== "true") {
    persistCheckpoint(context, { reason: "no configured model provider; no task was claimed" });
    writeOutputs({
      authorized: "false",
      queue_mode: "true",
      claimed: "false",
      issue_number: "",
      task_id: "",
      attempt_count: "",
      context_artifact_run_id: "",
    });
    writeSummary([
      "## Agent Team queue",
      "",
      "No task was claimed because no supported model provider secret is configured.",
      "Stale task recovery: " + recovery.recovered + " task(s).",
      "Queue state was reconciled and checkpointed without consuming an attempt.",
    ]);
    return;
  }

  const claimOutput = runNode("task-queue.mjs", ["claim"]);
  let claim;
  try {
    claim = JSON.parse(claimOutput);
  } catch {
    throw new Error("Task queue claim command returned invalid JSON.");
  }
  if (claim.claimed !== true || !claim.task) {
    const diagnosticOutput = runNode("task-queue.mjs", ["diagnose"]);
    let diagnostics;
    try {
      diagnostics = JSON.parse(diagnosticOutput);
    } catch {
      throw new Error("Queue dependency diagnostics command returned invalid JSON.");
    }
    persistCheckpoint(context, { reason: "no ready task was available; " + diagnostics.summary });
    writeOutputs({
      authorized: "false",
      queue_mode: "true",
      claimed: "false",
      issue_number: "",
      task_id: "",
      attempt_count: "",
      context_artifact_run_id: "",
    });
    writeSummary([
      "## Agent Team queue",
      "",
      "No task is currently ready. No provider call or task attempt was consumed.",
      "Stale task recovery: " + recovery.recovered + " task(s).",
      diagnostics.summary,
      ...diagnostics.candidates.slice(0, 20).map((candidate) => {
        const reasons = candidate.reasons.map((reason) => reason.type === "dependencies"
          ? "dependencies " + reason.tasks.map((task) => task.id + "=" + task.status).join(", ")
          : "retry after " + reason.retry_after).join("; ");
        return "- " + candidate.id + " (" + candidate.status + "): " + (candidate.ready ? "ready" : reasons);
      }),
    ]);
    return;
  }

  const task = claim.task;
  let issue;
  try {
    issue = findOrCreateIssue(task, context.repository);
    if (!task.issue_url) {
      runNode("task-queue.mjs", ["link-issue", task.id, "url=" + issue.html_url]);
    }
    const currentQueue = readJson(QUEUE_PATH);
    const currentTask = currentQueue.tasks.find((item) => item.id === task.id);
    if (!currentTask) throw new Error("Claimed task disappeared from the queue after issue linking.");
    validateQueueIssueIdentity({
      task: currentTask,
      issue,
      repository: context.repository,
      issueNumber: issue.number,
    });
    const comments = ensureAttemptComment(issue.number, currentTask, context);
    validateQueueIssueHandoff({
      queue: currentQueue,
      issue,
      comments,
      repository: context.repository,
      taskId: currentTask.id,
      issueNumber: issue.number,
      attemptCount: currentTask.attempt_count,
      runId: context.runId,
      ownerLogin: context.owner,
    });
    fs.rmSync(ARTIFACT_DIR, { recursive: true, force: true });
    await packContext({
      queuePath: QUEUE_PATH,
      maintenancePath: EVIDENCE_PATH,
      outputDir: ARTIFACT_DIR,
      runId: context.runId,
      taskId: currentTask.id,
    });
    persistCheckpoint(context, {
      taskId: currentTask.id,
      reason: "task claimed, linked, attempt marker verified and queue context artifact prepared",
    });
    writeOutputs({
      authorized: "true",
      queue_mode: "true",
      claimed: "true",
      issue_number: issue.number,
      task_id: currentTask.id,
      attempt_count: currentTask.attempt_count,
      context_artifact_run_id: context.runId,
    });
    writeSummary([
      "## Agent Team queue",
      "",
      "- Claimed task: " + currentTask.id,
      "- Issue: #" + issue.number,
      "- Attempt: " + currentTask.attempt_count,
      "- Context artifact run: " + context.runId,
      "- Merge/deploy: owner-controlled; this workflow does not merge or deploy.",
    ]);
  } catch (error) {
    try {
      releaseUnstarted(task.id, context.runId, error.message);
      persistCheckpoint(context, {
        taskId: task.id,
        reason: "dispatch preparation failed; unstarted claim was safely released",
      });
    } catch (recoveryError) {
      throw new AggregateError([error, recoveryError], "Queue dispatch preparation and safe claim recovery both failed.");
    }
    throw error;
  }
}

async function finalizeQueue(context) {
  await restoreQueue(context);
  await collectAndReconcile(context);
  const taskId = String(process.env.AGENT_TASK_ID || "");
  persistCheckpoint(context, {
    taskId,
    reason: "post-execution reconciliation; final run status is reconciled on the next scheduled cycle",
  });
  const stages = [
    ["Queue claim", process.env.AGENT_STAGE_PREPARE],
    ["PM planning", process.env.AGENT_STAGE_PM],
    ["Architecture", process.env.AGENT_STAGE_ARCHITECT],
    ["DEV implementation", process.env.AGENT_STAGE_DEV],
    ["Peer consultation", process.env.AGENT_STAGE_PEER],
    ["Recovery", process.env.AGENT_STAGE_RECOVERY],
    ["QA", process.env.AGENT_STAGE_QA],
    ["Security", process.env.AGENT_STAGE_SECURITY],
    ["Debugger", process.env.AGENT_STAGE_DEBUGGER],
    ["Release job", process.env.AGENT_STAGE_RELEASE],
    ["Resume guidance", process.env.AGENT_STAGE_RESUME],
  ];
  writeSummary([
    "## Agent Team queue reconciliation",
    "",
    "- Reconciled task: " + (taskId || "none"),
    "- Workflow run: " + context.runId,
    "",
    "### End-to-end stage evidence",
    ...stages.map(([name, result]) => "- " + name + ": " + (result || "unknown")),
    "- QA verdict: " + (process.env.AGENT_QA_PASSED || "unknown"),
    "- Security verdict: " + (process.env.AGENT_SECURITY_SAFE || "unknown"),
    "- Release job result: " + (process.env.AGENT_RELEASE_PR_RESULT || "unknown"),
    "- Created/reused PR: " + (process.env.AGENT_RELEASE_PR_URL || "not created"),
    "",
    "- Queue reconciliation: completed; durable checkpoint persisted after stage collection.",
    "- Completion remains evidence-based; merge and deployment remain owner-controlled.",
  ]);
}

async function main() {
  const [command] = process.argv.slice(2);
  const context = repositoryContext();

  if (command === "prepare") {
    const mode = resolveExecutionMode({
      eventName: process.env.GITHUB_EVENT_NAME,
      actor: process.env.GITHUB_ACTOR,
      repositoryOwner: context.owner,
      ref: process.env.GITHUB_REF,
      inputIssueNumber: process.env.INPUT_ISSUE_NUMBER || "",
      event: readEvent(),
    });
    if (!mode.authorized) {
      writeOutputs({
        authorized: "false",
        queue_mode: mode.mode === "queue" ? "true" : "false",
        claimed: "false",
        issue_number: "",
        task_id: "",
        attempt_count: "",
        context_artifact_run_id: "",
      });
      writeSummary(["## Agent Team queue", "", mode.reason || "Execution was not authorized."]);
      return;
    }
    if (mode.mode === "direct") {
      if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
        const issue = getIssue(mode.issueNumber, context.repository);
        if (!isEligibleManualDispatchIssue(issue)) {
          writeOutputs({
            authorized: "false",
            queue_mode: "false",
            claimed: "false",
            issue_number: "",
            task_id: "",
            attempt_count: "",
            context_artifact_run_id: "",
          });
          writeSummary(["## Agent Team", "", "Manual direct execution was rejected: the target must be an open non-queue issue with a title and body."]);
          return;
        }
      }
      writeOutputs({
        authorized: "true",
        queue_mode: "false",
        claimed: "false",
        issue_number: mode.issueNumber,
        task_id: "",
        attempt_count: "",
        context_artifact_run_id: "",
      });
      writeSummary(["## Agent Team", "", "Owner-authorized direct issue execution for issue #" + mode.issueNumber + "."]);
      return;
    }
    await prepareQueueTask(context);
    return;
  }

  if (command === "finalize") {
    await finalizeQueue(context);
    return;
  }

  throw new Error("Usage: node agent-queue-dispatcher.mjs <prepare|finalize>.");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error("Agent queue dispatcher failed: " + String(error?.message || error));
    process.exitCode = 1;
  });
}
