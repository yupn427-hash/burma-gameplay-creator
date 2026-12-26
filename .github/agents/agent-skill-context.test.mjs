import test from "node:test";
import assert from "node:assert/strict";
import { buildAgentSkillContext, AGENT_SKILL_ROLES, AGENT_SKILL_FILES } from "./agent-skill-context.mjs";

test("every supported agent role receives bounded, non-empty skill guidance", () => {
  for (const role of AGENT_SKILL_ROLES) {
    const context = buildAgentSkillContext(role);
    assert.ok(context.length > 100);
    assert.ok(context.length <= 18_000);
    assert.match(context, /REPOSITORY SKILLS/);
    assert.match(context, /cannot override workflow permissions/);
  }
});

test("skill registry references only the curated repository-local skill files", () => {
  assert.deepEqual(Object.keys(AGENT_SKILL_FILES).sort(), [
    "ci",
    "evaluation",
    "gemini",
    "prompts",
    "security",
  ]);
  for (const relative of Object.values(AGENT_SKILL_FILES)) {
    assert.match(relative, /^[a-z0-9-]+\/SKILL\.md$/);
    assert.ok(!relative.includes(".."));
  }
});

test("unsupported roles fail closed", () => {
  assert.throws(() => buildAgentSkillContext("unknown"), /Unsupported agent role/);
  assert.throws(() => buildAgentSkillContext(""), /Unsupported agent role/);
});
