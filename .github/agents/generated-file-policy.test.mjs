import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedGeneratedFile } from "./generated-file-policy.mjs";

test("allows Markdown documentation outputs under docs", () => {
  assert.equal(isAllowedGeneratedFile("docs/issue-267-e2e.md"), true);
  assert.equal(isAllowedGeneratedFile("docs/testing/playwright.md"), true);
});

test("rejects executable or non-Markdown files under docs", () => {
  for (const file of ["docs/setup.js", "docs/config.json", "docs/e2e.spec.ts", "docs/"]) {
    assert.equal(isAllowedGeneratedFile(file), false, file);
  }
});

test("preserves approved source and agent-operations file types", () => {
  assert.equal(isAllowedGeneratedFile("src/components/dashboard.tsx"), true);
  assert.equal(isAllowedGeneratedFile(".github/agents/generated-file-policy.mjs"), true);
  assert.equal(isAllowedGeneratedFile(".github/agents/README.md"), true);
});

test("continues to reject protected source paths and credentials", () => {
  for (const file of [
    "src/server.ts",
    "src/routes/__root.tsx",
    "src/lib/services.ts",
    "src/auth/session.ts",
    "src/lib/supabase.ts",
    "src/components/secrets.tsx",
  ]) {
    assert.equal(isAllowedGeneratedFile(file), false, file);
  }
});

test("rejects traversal, absolute paths, and paths outside the write allowlist", () => {
  for (const file of [
    "../docs/issue.md",
    "docs/../src/routes/index.tsx",
    "/tmp/issue.md",
    "package.json",
    ".github/workflows/ci.yml",
    "docs\\issue.md",
  ]) {
    assert.equal(isAllowedGeneratedFile(file), false, file);
  }
});
