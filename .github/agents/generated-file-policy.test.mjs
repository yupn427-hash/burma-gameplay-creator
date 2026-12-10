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

test("blocks server-only, authenticated, generated and worker configuration paths", () => {
  assert.equal(isAllowedGeneratedFile("src/lib/ai.server.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/subtitle-jobs.server.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/routes/_authenticated/account.tsx"), false);
  assert.equal(isAllowedGeneratedFile("src/worker-configuration.d.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/generated/api.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/types/api.generated.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/env.d.ts"), false);
});

test("protects the policy implementation, its tests, and internal checkpoints", () => {
  assert.equal(isAllowedGeneratedFile(".github/agents/generated-file-policy.mjs"), false);
  assert.equal(isAllowedGeneratedFile(".github/agents/generated-file-policy.test.mjs"), false);
  assert.equal(isAllowedGeneratedFile(".github/agents/agent-error.json"), false);
  assert.equal(isAllowedGeneratedFile(".github/agents/agent-patch-guard.mjs"), false);
});

test("blocks authenticated and credential-bearing path segments", () => {
  assert.equal(isAllowedGeneratedFile("src/routes/authenticated/settings.tsx"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/api-key-store.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/credentials.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/supabaseClient.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/secretStore.ts"), false);
  assert.equal(isAllowedGeneratedFile("src/lib/authSession.ts"), false);
});

test("rejects traversal, absolute paths, backslashes, and malformed paths", () => {
  assert.equal(isAllowedGeneratedFile("../docs/escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/../README.md"), false);
  assert.equal(isAllowedGeneratedFile("/tmp/escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs\\escape.md"), false);
  assert.equal(isAllowedGeneratedFile("docs/\0escape.md"), false);
  assert.equal(isAllowedGeneratedFile(null), false);
});
