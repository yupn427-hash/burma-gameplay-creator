import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const TASK_MARKER = "<!-- ai-agent-task -->";
export const APPROVAL_LABEL = "ai-agent-approved";

function parseList(value) {
  if (Array.isArray(value)) {
    return value
      .filter((item) => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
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
    return { allowed: true, reason: "Manual or scheduled dispatch." };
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
    if (labelList.includes(APPROVAL_LABEL)) {
      return { allowed: true, reason: "Issue carries the maintainer approval label." };
    }
    return { allowed: false, reason: "Non-owner issue requires the " + APPROVAL_LABEL + " label." };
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
    if (!approverList.includes(senderLogin)) {
      return { allowed: false, reason: "Label was not applied by an approved maintainer." };
    }
    return { allowed: true, reason: "Approved maintainer labeled a non-owner issue." };
  }

  return { allowed: false, reason: "Unsupported issue action: " + action };
}

function main() {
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
