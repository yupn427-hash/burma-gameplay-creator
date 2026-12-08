import fs from "node:fs";

export function validateManualDirectIssue({ issue, issueNumber, taskId, task, repositoryOwner, runtimeSha } = {}) {
  const fail = (reason) => ({ valid: false, reason });
  const number = Number(issueNumber);
  const owner = typeof repositoryOwner === "string" ? repositoryOwner.trim().toLowerCase() : "";
  const expectedTask = typeof task === "string" ? task.trim() : "";
  const sha = typeof runtimeSha === "string" ? runtimeSha.trim() : "";

  if (!Number.isSafeInteger(number) || number < 1) return fail("issue_number must be a positive integer.");
  if (!owner) return fail("repositoryOwner is required.");
  if (taskId !== "dispatcher-issue-" + number) return fail("task_id does not match the selected Issue.");
  if (!expectedTask) return fail("task input is empty.");
  if (!/^[0-9a-f]{40}$/.test(sha)) return fail("runtime_sha must be a full lowercase 40-character SHA.");
  if (!issue || typeof issue !== "object") return fail("Issue payload is missing.");
  if (Number(issue.number) !== number || issue.pull_request) return fail("Selected item is not the requested Issue.");
  if (issue.state !== "open") return fail("Issue must remain open.");
  if (String(issue.user?.login || "").toLowerCase() !== owner) return fail("Issue was not created by the repository Owner.");

  const labels = Array.isArray(issue.labels)
    ? issue.labels.map((label) => typeof label === "string" ? label : label?.name)
    : [];
  if (!labels.some((label) => typeof label === "string" && label.toLowerCase() === "dispatcher:auto")) {
    return fail("Issue is missing dispatcher:auto.");
  }

  const body = typeof issue.body === "string" ? issue.body : "";
  const marker = "<!-- ai-agent-task -->";
  const rows = body.split(/\r?\n/);
  const markerRows = rows.filter((line) => line.trim() === marker);
  if (markerRows.length !== 1) return fail("Issue must contain exactly one ai-agent-task marker line.");

  const issueTaskRows = rows.filter((line) => line.trim() !== marker);
  const runtimeLines = issueTaskRows
    .map((line, index) => ({ line, index, match: line.match(/^- Runtime SHA: ([0-9a-f]{40})$/) }))
    .filter((entry) => entry.match);
  if (runtimeLines.length !== 1) return fail("Issue task must contain exactly one Runtime SHA line.");

  const normalizedRows = [...issueTaskRows];
  normalizedRows[runtimeLines[0].index] = "- Runtime SHA: " + sha;
  const normalizedIssueTask = normalizedRows.join("\n").trim();
  if (normalizedIssueTask !== expectedTask) {
    return fail("Task input must exactly match Issue content after replacing its Runtime SHA with the validated runtime_sha.");
  }
  return { valid: true, normalizedTask: normalizedIssueTask };
}

function main() {
  if (process.argv[2] !== "verify") throw new Error("Usage: node manual-direct-issue.mjs verify");
  const path = process.env.ISSUE_JSON_PATH;
  if (!path) throw new Error("ISSUE_JSON_PATH is required.");
  const issue = JSON.parse(fs.readFileSync(path, "utf8"));
  const result = validateManualDirectIssue({
    issue,
    issueNumber: process.env.ISSUE_NUMBER,
    taskId: process.env.TASK_ID,
    task: process.env.TASK,
    repositoryOwner: process.env.REPOSITORY_OWNER,
    runtimeSha: process.env.RUNTIME_SHA,
  });
  if (!result.valid) throw new Error(result.reason);
  console.log("Verified Owner-created open Issue, dispatcher:auto label, unique task marker, exact task text and validated Runtime SHA.");
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
