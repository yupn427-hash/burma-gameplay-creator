import test from "node:test";
import assert from "node:assert/strict";
import { createGoalPlanCheckpoint, createIssueCommentArgs } from "./goal-plan-checkpoint.mjs";
const validPlan = () => ({
  goal: { id: "goal-demo", title: "Demo", outcome: "A working demo", acceptance_criteria: ["It works"] },
  tasks: [{ id: "task-demo", title: "Build demo", acceptance_criteria: ["Demo runs"], priority: 10, risk: "low", dependencies: [] }],
});
test("creates a versioned base64 checkpoint from a validated normalized plan", () => {
  const result = createGoalPlanCheckpoint(validPlan());
  assert.match(result.comment, /^<!-- agent-goal-plan-v1:[A-Za-z0-9+/=]+ -->/);
  const marker = result.comment.match(/agent-goal-plan-v1:([A-Za-z0-9+/=]+)/)[1];
  assert.deepEqual(JSON.parse(Buffer.from(marker, "base64").toString("utf8")), validPlan());
});
test("rejects malformed JSON", () => assert.throws(() => createGoalPlanCheckpoint("{bad"), /not valid JSON/));
test("rejects structurally invalid goal plans", () => {
  const plan = validPlan(); plan.tasks[0].dependencies = ["missing-task"];
  assert.throws(() => createGoalPlanCheckpoint(plan), /failed validation/);
});
test("rejects checkpoints larger than 40 KB", () => {
  const plan = validPlan(); plan.tasks[0].acceptance_criteria = ["x".repeat(41000)];
  assert.throws(() => createGoalPlanCheckpoint(plan), /40 KB limit/);
});

test("issue checkpoint CLI always supplies an explicit repository", () => {
  assert.deepEqual(createIssueCommentArgs("239", "checkpoint", "owner/repo"), ["issue", "comment", "239", "--repo", "owner/repo", "--body", "checkpoint"]);
  assert.throws(() => createIssueCommentArgs("239", "checkpoint", ""), /GITHUB_REPOSITORY/);
  assert.throws(() => createIssueCommentArgs("not-an-issue", "checkpoint", "owner/repo"), /issue number/);
});
