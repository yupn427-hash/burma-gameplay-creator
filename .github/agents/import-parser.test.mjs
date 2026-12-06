import test from "node:test";
import assert from "node:assert/strict";
import { isTrustedAgentComment, parseAgentGoalPlanComment } from "./import-parser.mjs";

const trustedBot = { login: "github-actions[bot]", type: "Bot" };

function validPlan() {
  return {
    goal: {
      id: "goal-demo",
      title: "Demo",
      outcome: "A working demo",
      acceptance_criteria: ["It works"],
    },
    tasks: [{
      id: "task-demo",
      title: "Build demo",
      acceptance_criteria: ["Demo runs"],
      priority: 10,
      risk: "low",
      dependencies: [],
    }],
  };
}

function checkpoint(plan = validPlan(), user = trustedBot) {
  const encoded = Buffer.from(JSON.stringify(plan), "utf8").toString("base64");
  return { user, body: "<!-- agent-goal-plan-v1:" + encoded + " -->\n**Validated goal plan checkpoint**" };
}

test("parses and validates the canonical checkpoint from the trusted GitHub Actions bot", () => {
  const result = parseAgentGoalPlanComment(checkpoint());
  assert.equal(result.success, true);
  assert.deepEqual(result.payload, validPlan());
});

test("rejects comments without the exact versioned base64 marker", () => {
  const result = parseAgentGoalPlanComment({
    user: trustedBot,
    body: "<!-- agent-goal-plan-v1 -->\n" + JSON.stringify(validPlan()),
  });
  assert.equal(result.success, false);
  assert.match(result.error, /marker/i);
});

test("rejects marker text embedded later in an otherwise ordinary comment", () => {
  const encoded = Buffer.from(JSON.stringify(validPlan())).toString("base64");
  const result = parseAgentGoalPlanComment({
    user: trustedBot,
    body: "Please inspect this.\n<!-- agent-goal-plan-v1:" + encoded + " -->",
  });
  assert.equal(result.success, false);
  assert.match(result.error, /start of the comment/i);
});

test("rejects duplicate checkpoint markers", () => {
  const valid = checkpoint();
  const result = parseAgentGoalPlanComment({
    user: trustedBot,
    body: valid.body + "\n" + valid.body.split("\n")[0],
  });
  assert.equal(result.success, false);
  assert.match(result.error, /exactly one/i);
});

test("rejects comments from untrusted users and non-canonical bot identities", () => {
  for (const user of [
    { login: "untrusted-user", type: "User" },
    { login: "github-actions[bot]", type: "User" },
    { login: "other-bot[bot]", type: "Bot" },
    undefined,
  ]) {
    const comment = checkpoint(validPlan(), user);
    if (user === undefined) delete comment.user;
    const result = parseAgentGoalPlanComment(comment);
    assert.equal(result.success, false);
    assert.match(result.error, /trusted GitHub Actions bot/i);
  }
});

test("identifies only the canonical GitHub Actions bot comment", () => {
  assert.equal(isTrustedAgentComment({ user: trustedBot }), true);
  assert.equal(isTrustedAgentComment({ user: { login: "github-actions[bot]", type: "User" } }), false);
  assert.equal(isTrustedAgentComment({ user: { login: "attacker", type: "Bot" } }), false);
  assert.equal(isTrustedAgentComment({}), false);
});

test("rejects malformed base64 and malformed JSON payloads", () => {
  const malformedBase64 = parseAgentGoalPlanComment({
    user: trustedBot,
    body: "<!-- agent-goal-plan-v1:bm90anNvbg -->",
  });
  assert.equal(malformedBase64.success, false);
  assert.match(malformedBase64.error, /encoding is invalid/i);

  const malformedJson = parseAgentGoalPlanComment({
    user: trustedBot,
    body: "<!-- agent-goal-plan-v1:" + Buffer.from("{ invalid json").toString("base64") + " -->",
  });
  assert.equal(malformedJson.success, false);
  assert.match(malformedJson.error, /not valid JSON/i);
});

test("rejects structurally invalid goal plans", () => {
  const plan = validPlan();
  plan.tasks[0].dependencies = ["missing-task"];
  const result = parseAgentGoalPlanComment(checkpoint(plan));
  assert.equal(result.success, false);
  assert.match(result.error, /failed validation/i);
});

test("rejects payloads larger than 40 KB", () => {
  const plan = validPlan();
  plan.tasks[0].acceptance_criteria = ["x".repeat(41_000)];
  const result = parseAgentGoalPlanComment(checkpoint(plan));
  assert.equal(result.success, false);
  assert.match(result.error, /40 KB limit/i);
});

test("rejects non-object comments and missing bodies", () => {
  assert.equal(parseAgentGoalPlanComment(null).success, false);
  assert.equal(parseAgentGoalPlanComment({ user: trustedBot }).success, false);
});
