import test from "node:test";
import assert from "node:assert/strict";
import {
  assertSourceRevisionUnchanged,
  normalizeUnifiedPatch,
  validateAppliedPaths,
  validateUnifiedPatch,
} from "./recovery-patch-validation.mjs";

const patch = [
  "diff --git a/.github/agents/sample.mjs b/.github/agents/sample.mjs",
  "--- a/.github/agents/sample.mjs",
  "+++ b/.github/agents/sample.mjs",
  "@@ -1,1 +1,1 @@",
  "-export const value = 1;",
  "+export const value = 2;",
  "",
].join("\n");

test("normalizes fenced patches and final newline", () => {
  assert.equal(normalizeUnifiedPatch("```diff\n" + patch.trimEnd() + "\n```"), patch);
});

test("validates complete unified diff metadata and exact allowlist", () => {
  const result = validateUnifiedPatch(patch, [".github/agents/sample.mjs"]);
  assert.deepEqual(result.paths, [".github/agents/sample.mjs"]);
  assert.equal(result.patch, patch);
});

test("rejects renames, duplicates, protected paths, traversal and missing hunk headers", () => {
  assert.throws(() => validateUnifiedPatch(patch + patch, [".github/agents/sample.mjs"]), /duplicate/);
  assert.throws(() => validateUnifiedPatch(patch.replace("b/.github/agents/sample.mjs", "b/.github/agents/other.mjs"), [".github/agents/sample.mjs"]), /Renames/);
  assert.throws(() => validateUnifiedPatch(patch, [".github/workflows/ai-agent-team.yml"]), /allowlist/);
  const traversalPatch = patch.replaceAll(".github/agents/sample.mjs", "../escape.mjs");
  assert.throws(() => validateUnifiedPatch(traversalPatch, ["../escape.mjs"]), /protected or outside/);
  assert.throws(() => validateUnifiedPatch(patch.replace("@@ -1,1 +1,1 @@", "@@ malformed @@"), [".github/agents/sample.mjs"]), /hunk/);
});

test("requires exact applied path equality and rejects unrelated working-tree changes", () => {
  assert.deepEqual(validateAppliedPaths({
    changedPaths: [".github/agents/sample.mjs"],
    patchPaths: [".github/agents/sample.mjs"],
    allowedPaths: [".github/agents/sample.mjs"],
  }), [".github/agents/sample.mjs"]);
  assert.throws(() => validateAppliedPaths({
    changedPaths: [".github/agents/sample.mjs", "src/unrelated.mjs"],
    patchPaths: [".github/agents/sample.mjs"],
    allowedPaths: [".github/agents/sample.mjs"],
  }), /exactly match/);
});

test("fails closed when local or remote source revision changes", () => {
  assert.equal(assertSourceRevisionUnchanged({
    expectedHead: "abc",
    actualHead: "abc",
    expectedRemoteHead: "def",
    actualRemoteHead: "def",
  }), true);
  assert.throws(() => assertSourceRevisionUnchanged({
    expectedHead: "abc",
    actualHead: "changed",
    expectedRemoteHead: "def",
    actualRemoteHead: "def",
  }), /HEAD changed/);
  assert.throws(() => assertSourceRevisionUnchanged({
    expectedHead: "abc",
    actualHead: "abc",
    expectedRemoteHead: "def",
    actualRemoteHead: "changed",
  }), /origin\/main changed/);
});
