import { TASK_MARKER } from "./issue-trigger-policy.mjs";

const BOT_LOGIN = "github-actions[bot]";

function positiveInteger(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(name + " must be a positive safe integer.");
  }
  return number;
}

function repositoryName(value) {
  const repository = String(value || "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("Repository must be a canonical owner/name value.");
  }
  return repository;
}

function validateTask(task) {
  if (!task || typeof task !== "object" || Array.isArray(task)) {
    throw new Error("Queue handoff requires a task object.");
  }
  if (typeof task.id !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(task.id)) {
    throw new Error("Queue task ID is invalid.");
  }
  if (typeof task.title !== "string" || !task.title.trim() || task.title.length > 180 ||
      /[\r\n\u0000-\u001f]/.test(task.title) ||
      task.title.includes(TASK_MARKER) ||
      task.title.includes("<!-- queue-task-id:") ||
      task.title.includes("<!-- agent-queue-attempt-v1:")) {
    throw new Error("Queue task title is invalid.");
  }
  if (typeof task.description !== "string" || !task.description.trim() ||
      task.description.includes(TASK_MARKER) ||
      task.description.includes("<!-- queue-task-id:") ||
      task.description.includes("<!-- agent-queue-attempt-v1:")) {
    throw new Error("Queue task description is invalid or contains reserved handoff markers.");
  }
  if (!Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length === 0 ||
      task.acceptance_criteria.some((item) =>
        typeof item !== "string" || !item.trim() ||
        item.includes(TASK_MARKER) ||
        item.includes("<!-- queue-task-id:") ||
        item.includes("<!-- agent-queue-attempt-v1:")
      )) {
    throw new Error("Queue task acceptance criteria are invalid.");
  }
  if (task.risk !== undefined &&
      (typeof task.risk !== "string" ||
       task.risk.includes(TASK_MARKER) ||
       task.risk.includes("<!-- queue-task-id:") ||
       task.risk.includes("<!-- agent-queue-attempt-v1:"))) {
    throw new Error("Queue task risk must be a string without reserved handoff markers.");
  }
  if (task.checkpoint !== undefined &&
      (typeof task.checkpoint !== "string" ||
       task.checkpoint.includes(TASK_MARKER) ||
       task.checkpoint.includes("<!-- queue-task-id:") ||
       task.checkpoint.includes("<!-- agent-queue-attempt-v1:"))) {
    throw new Error("Queue task checkpoint must be a string without reserved handoff markers.");
  }
  if (task.dependencies !== undefined &&
      (!Array.isArray(task.dependencies) ||
       task.dependencies.some((item) => typeof item !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(item)))) {
    throw new Error("Queue task dependencies must be an array of stable task IDs.");
  }
  if (!Number.isSafeInteger(task.attempt_count) || task.attempt_count < 1) {
    throw new Error("Queue task attempt_count must be a positive safe integer.");
  }
  return task;
}

export function buildQueueIssueTitle(taskInput) {
  const task = validateTask(taskInput);
  const title = "Agent Task: " + task.id + " — " + task.title;
  if (title.length > 256) throw new Error("Queue task issue title exceeds GitHub's title limit.");
  return title;
}

export function buildQueueIssueBody(taskInput) {
  const task = validateTask(taskInput);
  const criteria = task.acceptance_criteria.map((item) => "- " + item).join("\n");
  const dependencies = Array.isArray(task.dependencies) && task.dependencies.length
    ? task.dependencies.map((item) => "- " + item).join("\n")
    : "- None";
  const body = [
    TASK_MARKER,
    "<!-- queue-task-id: " + task.id + " -->",
    "# " + task.title,
    "## Objective",
    task.description,
    "## Acceptance criteria",
    criteria,
    "## Dependencies",
    dependencies,
    "## Risk",
    String(task.risk || "Not specified"),
    "## Existing checkpoint",
    String(task.checkpoint || "No previous implementation checkpoint."),
    "## Execution constraints",
    "- Follow the Agent Team file policy and PM-approved exact path allowlist.",
    "- Validate changes with the required QA and Security gates.",
    "- Open a pull request for owner review; do not merge or deploy.",
  ].join("\n\n");
  if (Array.from(body).length > 5000) {
    throw new Error("Queue task issue body exceeds the Agent Team task-input limit.");
  }
  return body;
}

export function buildQueueAttemptMarker({ taskId, attemptCount, runId } = {}) {
  if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(taskId)) {
    throw new Error("Queue attempt marker task ID is invalid.");
  }
  const attempt = positiveInteger(attemptCount, "attemptCount");
  const run = positiveInteger(runId, "runId");
  return "<!-- agent-queue-attempt-v1:" + taskId + ":" + attempt + ":" + run + " -->";
}

export function validateQueueIssueIdentity({ task, issue, repository, issueNumber } = {}) {
  const repo = repositoryName(repository);
  const number = positiveInteger(issueNumber, "issueNumber");
  validateTask(task);
  const expectedUrl = "https://github.com/" + repo + "/issues/" + number;
  if (task.issue_url !== expectedUrl) {
    throw new Error("Queue task is not linked to the requested canonical issue.");
  }
  if (!issue || typeof issue !== "object" || Array.isArray(issue) ||
      issue.pull_request || issue.number !== number || issue.state !== "open" ||
      issue.html_url !== expectedUrl) {
    throw new Error("Queue task issue is not the expected open issue in this repository.");
  }
  const allowedAuthors = new Set([BOT_LOGIN, String(repo.split("/")[0]).toLowerCase()]);
  if (!allowedAuthors.has(String(issue.user?.login || "").toLowerCase())) {
    throw new Error("Queue task issue was not created by the repository owner or GitHub Actions bot.");
  }

  const body = typeof issue.body === "string" ? issue.body : "";
  const taskMarker = "<!-- queue-task-id: " + task.id + " -->";
  const isLegacyGoalIssue = typeof issue.title === "string" &&
    /^\\[Agent Queue\\]\\s*/i.test(issue.title);
  const taskContentMatches = isLegacyGoalIssue ||
    (body.includes(task.description) &&
     task.acceptance_criteria.every((criterion) => body.includes(criterion)));
  if (body.split(TASK_MARKER).length - 1 !== 1 ||
      body.split(taskMarker).length - 1 !== 1 ||
      typeof issue.title !== "string" || !issue.title.trim() ||
      !taskContentMatches) {
    throw new Error("Queue task issue content does not match the claimed task.");
  }

  return {
    valid: true,
    repository: repo,
    issue_number: number,
    issue_url: expectedUrl,
    task_id: task.id,
  };
}

export function validateQueueIssueHandoff({
  queue,
  issue,
  comments,
  repository,
  taskId,
  issueNumber,
  attemptCount,
  runId,
  ownerLogin,
} = {}) {
  const repo = repositoryName(repository);
  const number = positiveInteger(issueNumber, "issueNumber");
  const attempt = positiveInteger(attemptCount, "attemptCount");
  const run = positiveInteger(runId, "runId");
  if (!Array.isArray(queue?.tasks)) throw new Error("Queue handoff snapshot is invalid.");
  const task = queue.tasks.find((item) => item?.id === taskId);
  if (!task) throw new Error("Queue handoff snapshot does not contain the requested task.");
  validateTask(task);
  if (task.status !== "in_progress") throw new Error("Queue handoff task is not in_progress.");
  if (task.attempt_count !== attempt) throw new Error("Queue handoff attempt count does not match the claimed task.");
  if (task.claimed_by !== "github-actions:" + run) throw new Error("Queue handoff claim does not match the current workflow run.");

  const identity = validateQueueIssueIdentity({
    task,
    issue,
    repository: repo,
    issueNumber: number,
  });
  if (ownerLogin && String(ownerLogin).toLowerCase() !== repo.split("/")[0].toLowerCase()) {
    throw new Error("Queue handoff owner identity does not match the repository owner.");
  }

  if (!Array.isArray(comments)) throw new Error("Queue handoff issue comments must be an array.");
  const attemptMarker = buildQueueAttemptMarker({ taskId: task.id, attemptCount: attempt, runId: run });
  const matchingComments = comments.filter((comment) =>
    comment?.user?.login === BOT_LOGIN &&
    comment?.user?.type === "Bot" &&
    typeof comment.body === "string" &&
    comment.body.split(attemptMarker).length - 1 === 1
  );
  if (matchingComments.length !== 1) {
    throw new Error("Queue handoff requires exactly one trusted attempt marker comment for this run.");
  }

  return {
    ...identity,
    attempt_count: attempt,
    run_id: run,
  };
}
