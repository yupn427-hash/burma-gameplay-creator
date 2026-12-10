import test from "node:test";
import assert from "node:assert/strict";
import { bindPersistedAcceptanceCriteria, buildQueueTaskPlan, formatQueueTaskPrompt, resolveAgentTaskContext, resolveQueueTaskContext } from "./queue-task-context.mjs";

const task = {
  id: "queue-task-one", title: "Implement saved filters", description: "Add saved filters to the library.",
  status: "in_progress", priority: 70, dependencies: ["base-task"], attempt_count: 2,
  created_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-02T09:00:00.000Z",
  retry_after: null, checkpoint: "Previous run paused after quota exhaustion.",
  acceptance_criteria: ["Users can save a filter.", "Users can remove a saved filter."],
  definition_of_done: ["Focused tests pass.", "Type-check and lint pass."],
  estimated_files: 3, risk: "routine",
};
const snapshot = JSON.stringify({ schema_version: 1, tasks: [task, {
  id: "base-task", title: "Base", description: "Base task", status: "completed", priority: 10,
  dependencies: [], attempt_count: 1, created_at: "2026-12-01T00:00:00.000Z",
  retry_after: null, checkpoint: "Complete", acceptance_criteria: ["Base is complete"],
}] });

test("resolves only the exact claimed task from a validated durable queue snapshot", () => {
  const result = resolveQueueTaskContext(snapshot, task.id);
  assert.equal(result.id, task.id);
  assert.equal(result.status, "in_progress");
  assert.deepEqual(result.definition_of_done, task.definition_of_done);
  assert.notEqual(result, task);
});

test("does not replan or silently fall back when a queue task snapshot is missing or stale", () => {
  assert.equal(resolveQueueTaskContext(snapshot, ""), null);
  assert.throws(() => resolveQueueTaskContext("", task.id), /queue snapshot is required/);
  assert.throws(() => resolveQueueTaskContext("{bad", task.id), /not valid JSON/);
  assert.throws(() => resolveQueueTaskContext(snapshot, "missing-task"), /absent from the validated queue/);
  const queued = JSON.parse(snapshot);
  queued.tasks[0].status = "queued";
  assert.throws(() => resolveQueueTaskContext(JSON.stringify(queued), task.id), /must be claimed/);
});

test("formats the persisted acceptance criteria, DoD, dependencies and checkpoint", () => {
  const prompt = formatQueueTaskPrompt(task);
  assert.match(prompt, /already-planned durable queue task/);
  assert.match(prompt, /Users can save a filter/);
  assert.match(prompt, /Focused tests pass/);
  assert.match(prompt, /base-task/);
  assert.match(prompt, /Previous run paused after quota exhaustion/);
  const maintenancePrompt = formatQueueTaskPrompt({ ...task, source_task_id: "blocked-parent", signal_type: "blocked_task" });
  assert.match(maintenancePrompt, /Do not change or mark the source task complete/);
});

test("builds a deterministic local plan without a new planner call", () => {
  const plan = buildQueueTaskPlan(task);
  assert.equal(plan.resumed_from_queue, true);
  assert.equal(plan.goal.id, task.id);
  assert.deepEqual(plan.executionOrder, [task.id]);
  assert.deepEqual(plan.tasks[0].definition_of_done, task.definition_of_done);
});

test("supplies a bounded planning contract for legacy queue tasks without optional fields", () => {
  const legacy = { ...task };
  delete legacy.definition_of_done;
  delete legacy.estimated_files;
  const plan = buildQueueTaskPlan(legacy);
  assert.equal(plan.planning_version, 2);
  assert.equal(plan.tasks[0].estimated_files, 5);
  assert.equal(plan.tasks[0].definition_of_done.length, 3);
  assert.deepEqual(plan.goal.definition_of_done, plan.tasks[0].definition_of_done);
});

test("binds Chief review criteria to the immutable durable queue criteria", () => {
  const modelPlan = {
    summary: "Model-authored summary",
    acceptance_criteria: ["The model attempted to weaken this criterion."],
  };
  const bound = bindPersistedAcceptanceCriteria(modelPlan, task);
  assert.deepEqual(bound.acceptance_criteria, task.acceptance_criteria);
  assert.notEqual(bound.acceptance_criteria, task.acceptance_criteria);
  assert.deepEqual(modelPlan.acceptance_criteria, ["The model attempted to weaken this criterion."]);
  assert.throws(() => bindPersistedAcceptanceCriteria(modelPlan, { acceptance_criteria: [] }), /durable queue acceptance criteria/);
});


test("App Task mode resolves from trusted Issue metadata without requiring a queue snapshot", async () => {
  const { resolveAgentTaskContext } = await import("./queue-task-context.mjs");
  assert.equal(resolveAgentTaskContext({
    taskMode: "app_issue",
    queueSnapshot: "",
    taskId: "app-issue-424",
    issueNumber: "424",
    rawTask: "Test the App Task dispatcher without changing code.",
  }), null);
});

test("direct Issue mode does not require queue context but validates its Issue-bound task ID", async () => {
  const { resolveAgentTaskContext } = await import("./queue-task-context.mjs");
  assert.equal(resolveAgentTaskContext({
    taskMode: "direct_issue",
    queueSnapshot: "",
    taskId: "dispatcher-issue-425",
    issueNumber: "425",
    rawTask: "Run the verified direct Issue task.",
  }), null);
  assert.throws(() => resolveAgentTaskContext({
    taskMode: "direct_issue",
    queueSnapshot: "",
    taskId: "dispatcher-issue-424",
    issueNumber: "425",
    rawTask: "Run the verified direct Issue task.",
  }), /does not match its Issue number/);
});

test("queue mode still fails closed when its required snapshot is missing", () => {
  assert.throws(() => resolveAgentTaskContext({
    taskMode: "queue",
    queueSnapshot: "",
    taskId: task.id,
    issueNumber: "424",
    rawTask: task.description,
  }), /queue snapshot is required/);
});

test("unknown task modes fail closed rather than bypassing queue validation", () => {
  assert.throws(() => resolveAgentTaskContext({
    taskMode: "unexpected_mode",
    queueSnapshot: "",
    taskId: "some-task",
    issueNumber: "424",
    rawTask: "Task description",
  }), /Unsupported AGENT_TASK_MODE/);
});
