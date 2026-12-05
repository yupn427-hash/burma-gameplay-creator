import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedGeneratedFile } from "./generated-file-policy.mjs";

test("allows root-level Markdown documentation when explicitly requested", () => {
  assert.equal(isAllowedGeneratedFile("docs/issue-267-e2e.md"), true);
});

test("rejects nested docs, non-Markdown docs, and protected documentation paths", () => {
  assert.equal(isAllowedGeneratedFile("docs/testing/e2e.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/e2e.ts"), false);
  assert.equal(isAllowedGeneratedFile("docs/auth.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/supabase-notes.md"), false);
});

test("preserves existing application source and agent tooling allowlists", () => {
  assert.equal(isAllowedGeneratedFile("src/components/Button.tsx"), true);
  assert.equal(isAllowedGeneratedFile(".github/agents/run-agents.mjs"), true);
  assert.equal(isAllowedGeneratedFile(".github/agents/README.md"), true);
});

test("rejects protected application files and workflow changes", () => {
  assert.equal(isAllowedGeneratedFile("src/server.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/routes/__root.tsx"), false);
  assert.equal(isAllowedGeneratedFile("src/routeTree.gen.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/auth.ts"), false);
  assert.equal(isAllowedGeneratedFile(".github/workflows/ci.yml"), false);
  assert.equal(isAllowedGeneratedFile("package.json"), false);
});

test("rejects traversal, absolute paths, backslashes, and malformed paths", () => {
  assert.equal(isAllowedGeneratedFile("../docs/escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/../README.md"), false);
  assert.equal(isAllowedGeneratedFile("/tmp/escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs\\escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/\0escape.md"), false);
  assert.equal(isAllowedGeneratedFile(null), false);
});
