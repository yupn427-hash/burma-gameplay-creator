import { validateTaskQueue } from "./task-queue.mjs";

/** Resolve a dispatcher-claimed task from the exact validated queue snapshot. */
export function resolveQueueTaskContext(queueSnapshot, taskId) {
  if (typeof taskId !== "string" || !taskId.trim()) return null;
  if (typeof queueSnapshot !== "string" || !queueSnapshot.trim()) {
    throw new Error("A queue snapshot is required when AGENT_TASK_ID is supplied.");
  }
  let queue;
  try {
    queue = JSON.parse(queueSnapshot);
  } catch {
    throw new Error("The supplied queue snapshot is not valid JSON.");
  }
  validateTaskQueue(queue);
  const task = queue.tasks.find((item) => item.id === taskId);
  if (!task) throw new Error("AGENT_TASK_ID is absent from the validated queue snapshot: " + taskId);
  if (task.status !== "in_progress") {
    throw new Error("Queue task must be claimed before execution; current status is " + task.status + ".");
  }
  return structuredClone(task);
}

/** Format the already-planned task contract for all agent roles without replanning it. */
export function formatQueueTaskPrompt(task) {
  if (!task || typeof task.id !== "string" || typeof task.title !== "string" || typeof task.description !== "string") {
    throw new Error("A validated queue task is required.");
  }
  const lines = [
    "Continue this existing, already-planned durable queue task. Do not create a new goal, replace its task ID, or expand its scope.",
    "Queue task ID: " + task.id,
    "Title: " + task.title,
    "Description: " + task.description,
    "Acceptance criteria:",
    ...(task.acceptance_criteria || []).map((item) => "- " + item),
  ];
  if (Array.isArray(task.definition_of_done) && task.definition_of_done.length) {
    lines.push("Definition of Done:", ...task.definition_of_done.map((item) => "- " + item));
  }
  if (task.source_task_id) {
    lines.push("Source task ID: " + task.source_task_id, "Maintenance signal: " + (task.signal_type || "unspecified"), "Do not change or mark the source task complete as part of this diagnosis.");
  }
  lines.push(
    "Dependencies: " + ((task.dependencies || []).join(", ") || "none"),
    "Risk: " + (task.risk || "routine"),
    "Estimated files: " + (task.estimated_files ?? "not specified"),
    "Current checkpoint: " + (task.checkpoint || "No prior checkpoint recorded."),
    "This run is a bounded continuation of the claimed task, not a new planning request.",
  );
  return lines.join("\n");
}

/** Supply the stored queue plan to Chief without another Goal Planner provider call. */
export function buildQueueTaskPlan(task) {
  const definitionOfDone = task.definition_of_done?.length
    ? [...task.definition_of_done]
    : [
        "Every persisted acceptance criterion is satisfied.",
        "Focused tests and applicable repository checks pass.",
        "The implementation remains within the approved task scope.",
      ];
  const taskRecord = {
    id: task.id,
    title: task.title,
    acceptance_criteria: [...task.acceptance_criteria],
    dependencies: [...task.dependencies],
    priority: task.priority,
    risk: task.risk || "routine",
    estimated_files: task.estimated_files ?? 5,
    definition_of_done: definitionOfDone,
  };
  return {
    planning_version: 2,
    goal: {
      id: task.goal_id || task.id,
      title: task.goal_title || task.title,
      outcome: task.goal_outcome || task.description,
      acceptance_criteria: [...task.acceptance_criteria],
      definition_of_done: definitionOfDone,
    },
    tasks: [taskRecord],
    executionOrder: [task.id],
    resumed_from_queue: true,
  };
}

/** Preserve the durable queue's acceptance criteria against model-authored rewrites. */
export function bindPersistedAcceptanceCriteria(plan, task) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
      !Array.isArray(plan.acceptance_criteria) ||
      !task || typeof task !== "object" || Array.isArray(task) ||
      !Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length < 1 ||
      task.acceptance_criteria.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error("A validated Chief plan and durable queue acceptance criteria are required.");
  }
  return { ...plan, acceptance_criteria: [...task.acceptance_criteria] };
}


/**
 * Resolve task context according to its trusted dispatch mode.
 * Queue tasks remain bound to a validated, claimed snapshot. Issue-originated
 * tasks use their preflight-validated Issue metadata and the raw task text.
 */
export function resolveAgentTaskContext({ taskMode, queueSnapshot, taskId, issueNumber, rawTask }) {
  if (typeof taskId !== "string" || !taskId.trim()) return null;
  const mode = typeof taskMode === "string" && taskMode.trim() ? taskMode.trim() : "queue";
  if (mode === "queue") return resolveQueueTaskContext(queueSnapshot, taskId);
  if (mode !== "app_issue" && mode !== "direct_issue") {
    throw new Error("Unsupported AGENT_TASK_MODE for a task ID: " + mode);
  }
  const issue = Number(issueNumber);
  if (!Number.isSafeInteger(issue) || issue < 1 || String(issue) !== String(issueNumber).trim()) {
    throw new Error("A valid AGENT_ISSUE_NUMBER is required for Issue-originated tasks.");
  }
  const expectedTaskId = (mode === "app_issue" ? "app-issue-" : "dispatcher-issue-") + issue;
  if (taskId !== expectedTaskId) {
    throw new Error("Issue-originated task ID does not match its Issue number.");
  }
  if (typeof rawTask !== "string" || !rawTask.trim()) {
    throw new Error("A task description is required for Issue-originated tasks.");
  }
  return null;
}
