import { validateGoalPlan } from "./goal-plan-validator.mjs";
import { validateTaskQueue } from "./task-queue.mjs";

/**
 * Merge one validated plan into the durable queue.
 * Existing goal IDs are idempotent; partial or conflicting plans fail closed.
 */
export function mergeGoalPlanIntoQueue(queue, candidate, { now = Date.now() } = {}) {
  validateTaskQueue(queue);
  const validation = validateGoalPlan(candidate);
  if (!validation.valid) throw new Error("Invalid goal plan: " + validation.errors.join("; "));
  const plan = validation.plan;
  const plannedIds = plan.tasks.map((task) => task.id);
  const existingForGoal = queue.tasks.filter((task) => task.goal_id === plan.goal.id);
  if (existingForGoal.length) {
    const existingIds = new Set(existingForGoal.map((task) => task.id));
    if (plannedIds.length !== existingIds.size || plannedIds.some((id) => !existingIds.has(id))) {
      throw new Error("Goal already exists in the queue with a different or incomplete task set: " + plan.goal.id);
    }
    return { queue, addedTaskIds: [], duplicate: true };
  }
  const existingIds = new Set(queue.tasks.map((task) => task.id));
  const collision = plannedIds.find((id) => existingIds.has(id));
  if (collision) throw new Error("Planned task ID already exists in queue: " + collision);
  const timestamp = new Date(now).toISOString();
  const added = plan.tasks.map((task) => ({
    id: task.id,
    title: task.title,
    description: task.definition_of_done
      ? [
          typeof task.description === "string" && task.description.trim() ? task.description.trim() : "Implement the planned task.",
          "Acceptance criteria:\n" + task.acceptance_criteria.map((item) => "- " + item).join("\n"),
          "Definition of done:\n" + task.definition_of_done.map((item) => "- " + item).join("\n"),
        ].join("\n\n")
      : typeof task.description === "string" && task.description.trim() ? task.description.trim() : task.acceptance_criteria.join("\n"),
    status: "queued",
    priority: task.priority,
    dependencies: [...task.dependencies],
    attempt_count: 0,
    created_at: timestamp,
    retry_after: null,
    checkpoint: "Added from validated goal plan; implementation has not started.",
    acceptance_criteria: [...task.acceptance_criteria],
    goal_id: plan.goal.id,
    goal_title: plan.goal.title,
    goal_outcome: plan.goal.outcome,
    risk: task.risk.trim(),
    ...(Number.isInteger(task.estimated_files) ? { estimated_files: task.estimated_files } : {}),
    ...(Array.isArray(task.definition_of_done) ? { definition_of_done: [...task.definition_of_done] } : {}),
  }));
  const next = { ...queue, tasks: [...queue.tasks, ...added], updated_at: timestamp };
  validateTaskQueue(next);
  return { queue: next, addedTaskIds: added.map((task) => task.id), duplicate: false };
}
