import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export const TASK_MARKER = "<!-- ai-agent-task -->";
export const APPROVAL_LABEL = "ai-agent-approved";

function parseList(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Decide whether an issue event may start the AI Agent Team.
 * Fail closed for every path that is not explicitly allowed.
 */
export function evaluateIssueTrigger({
  eventName,
  action = "",
  authorAssociation = "",
  issueState = "",
  hasMarker = false,
  labels = [],
  labelName = "",
  senderLogin = "",
  approvers = [],
} = {}) {
  if (eventName === "workflow_dispatch") {
    return { allowed: true, reason: "Manual workflow dispatch." };
  }
  if (eventName !== "issues") {
    return { allowed: false, reason: "Unsupported event: " + eventName };
  }
  if (!hasMarker) {
    return { allowed: false, reason: "Missing ai-agent-task marker." };
  }
  if (issueState !== "open") {
    return { allowed: false, reason: "Issue is not open." };
  }

  const labelList = parseList(labels);
  const approverList = parseList(approvers);

  if (action === "opened" || action === "reopened") {
    if (authorAssociation === "OWNER") {
      return { allowed: true, reason: "Repository owner." };
    }
    return { allowed: false, reason: "Non-owner issue must be approved by an authorized labeler after creation." };
  }

  if (action === "labeled") {
    if (labelName !== APPROVAL_LABEL) {
      return { allowed: false, reason: "Ignoring unrelated label: " + labelName };
    }
    if (authorAssociation === "OWNER") {
      return { allowed: false, reason: "Owner issues already trigger on open or reopen." };
    }
    if (!labelList.includes(APPROVAL_LABEL)) {
      return { allowed: false, reason: "Approval label is not present on the issue." };
    }
    if (!approverList.includes(String(senderLogin).trim().toLowerCase())) {
      return { allowed: false, reason: "Label was not applied by an approved maintainer." };
    }
    return { allowed: true, reason: "Approved maintainer labeled a non-owner issue." };
  }

  return { allowed: false, reason: "Unsupported issue action: " + action };
}


/**
 * Validate task text without changing issue-trigger authorization.
 * Issue tasks must contain the marker; workflow_dispatch tasks do not.
 */
export function validateTaskInput({ eventName, inputTask = "", issueBody = "" } = {}) {
  let task;

  if (eventName === "workflow_dispatch") {
    task = typeof inputTask === "string" ? inputTask : "";
  } else if (eventName === "issues") {
    const body = typeof issueBody === "string" ? issueBody : "";
    if (!body.includes(TASK_MARKER)) {
      return { valid: false, task: "", errorKind: "task_input_error", reasonCode: "missing_task_marker" };
    }
    task = body
      .split(/\r?\n/)
      .filter((line) => !line.includes(TASK_MARKER) && !/^<!-- app-agent-task-user:[^>]+ -->$/.test(line.trim()))
      .join("\n");
  } else {
    return { valid: false, task: "", errorKind: "task_input_error", reasonCode: "missing_task_marker" };
  }

  task = task.trim();
  if (!task) {
    return { valid: false, task: "", errorKind: "task_input_error", reasonCode: "empty_task" };
  }
  if (Array.from(task).length > 5000) {
    return { valid: false, task: "", errorKind: "task_input_error", reasonCode: "task_too_long" };
  }
  return { valid: true, task, errorKind: "", reasonCode: "" };
}

export function createTaskOutputDelimiter(task, uuidFactory = randomUUID) {
  if (typeof task !== "string") throw new TypeError("Task must be a string.");
  if (typeof uuidFactory !== "function") throw new TypeError("UUID factory must be a function.");

  let delimiter = "TASK_" + uuidFactory().replace(/-/g, "");
  while (task.split(/\r?\n/).includes(delimiter)) {
    delimiter = "TASK_" + uuidFactory().replace(/-/g, "");
  }
  return delimiter;
}

function runTaskValidation() {
  const result = validateTaskInput({
    eventName: process.env.EVENT_NAME,
    inputTask: process.env.INPUT_TASK,
    issueBody: process.env.ISSUE_BODY,
  });
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) throw new Error("GITHUB_OUTPUT is required for task validation.");

  const lines = [];
  if (result.valid) {
    const delimiter = createTaskOutputDelimiter(result.task);
    lines.push("task<<" + delimiter, result.task, delimiter);
  }
  const message = result.valid ? "" : "Task input validation failed: " + result.reasonCode + ".";
  lines.push(
    "error_kind=" + result.errorKind,
    "error_reason=" + result.reasonCode,
    "error_message=" + message,
  );
  fs.appendFileSync(outputPath, lines.join("\n") + "\n");

  if (!result.valid) {
    console.error(message);
    process.exitCode = 1;
  }
}

function main() {
  if (process.env.MODE === "validate-task") {
    runTaskValidation();
    return;
  }
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("GITHUB_EVENT_PATH is required.");
  const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
  const issue = event.issue || {};
  const labels = Array.isArray(issue.labels)
    ? issue.labels
        .map((label) => (typeof label === "string" ? label : label?.name))
        .filter((label) => typeof label === "string" && label.trim())
    : [];
  const result = evaluateIssueTrigger({
    eventName: process.env.EVENT_NAME,
    action: event.action,
    authorAssociation: issue.author_association,
    issueState: issue.state,
    hasMarker: String(issue.body || "").includes(TASK_MARKER),
    labels,
    labelName: event.label?.name,
    senderLogin: event.sender?.login,
    approvers: process.env.APPROVERS,
  });
  console.log("Issue trigger decision: " + (result.allowed ? "ALLOW" : "DENY") + " - " + result.reason);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      "allowed=" + result.allowed + "\nreason=" + result.reason.replace(/\r?\n/g, " ") + "\n",
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
