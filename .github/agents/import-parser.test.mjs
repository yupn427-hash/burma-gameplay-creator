// .github/agents/import-parser.test.mjs
import test from "node:test";
import assert from "node:assert";
import { parseAgentGoalPlanComment } from "./import-parser.mjs";

test("parses valid agent-goal-plan-v1 comment from trusted owner", () => {
  const body = `<!-- agent-goal-plan-v1 -->\n\`\`\`json\n{\n  "goal": "Test goal",\n  "steps": ["step 1"]\n}\n\`\`\``;
  const result = parseAgentGoalPlanComment(body, "owner-user", ["owner-user"]);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.payload, { goal: "Test goal", steps: ["step 1"] });
});

test("rejects comment lacking the correct marker", () => {
  const body = `\`\`\`json\n{\n  "goal": "Test goal"\n}\n\`\`\``;
  const result = parseAgentGoalPlanComment(body, "owner-user", ["owner-user"]);
  assert.strictEqual(result.success, false);
  assert.match(result.error, /marker/i);
});

test("rejects comment from untrusted source", () => {
  const body = `<!-- agent-goal-plan-v1 -->\n{\n  "goal": "Test goal"\n}`;;
  const result = parseAgentGoalPlanComment(body, "untrusted-user", ["owner-user"]);
  assert.strictEqual(result.success, false);
  assert.match(result.error, /trusted source/i);
});

test("rejects comment with malformed JSON", () => {
  const body = `<!-- agent-goal-plan-v1 -->\n{ invalid json }`;
  const result = parseAgentGoalPlanComment(body, "owner-user", ["owner-user"]);
  assert.strictEqual(result.success, false);
  assert.match(result.error, /Malformed JSON/i);
});
