import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildAgentSkillContext,
  AGENT_SKILL_ROLES,
  AGENT_SKILL_FILES,
  assertNoSymlinkPath,
} from "./agent-skill-context.mjs";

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

test("symlinked skill root is rejected", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skill-root-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const realRoot = path.join(temp, "real-skills");
  const linkedRoot = path.join(temp, "linked-skills");
  fs.mkdirSync(realRoot);
  fs.symlinkSync(realRoot, linkedRoot, "dir");
  assert.throws(() => assertNoSymlinkPath(path.join(linkedRoot, "skill", "SKILL.md")), /symbolic links/);
});

test("symlinked parent directory is rejected", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skill-parent-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const realParent = path.join(temp, "real-parent");
  const linkedParent = path.join(temp, "linked-parent");
  fs.mkdirSync(realParent);
  fs.symlinkSync(realParent, linkedParent, "dir");
  assert.throws(() => assertNoSymlinkPath(path.join(linkedParent, "SKILL.md")), /symbolic links/);
});

test("symlinked final skill file is rejected", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "agent-skill-file-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const realFile = path.join(temp, "real-SKILL.md");
  const linkedFile = path.join(temp, "SKILL.md");
  fs.writeFileSync(realFile, "---\ntitle: test\n---\n# Test\n");
  fs.symlinkSync(realFile, linkedFile, "file");
  assert.throws(() => assertNoSymlinkPath(linkedFile), /symbolic links/);
});
