import test from "node:test";
import assert from "node:assert/strict";
import { allowedFile } from "./agent-path-policy.mjs";

test("allows ordinary application source files", () => {
  assert.equal(allowedFile("src/components/Sidebar.tsx"), true);
  assert.equal(allowedFile("src/components/ui/button.tsx"), true);
  assert.equal(allowedFile("src/styles.css"), true);
});

test("allows scoped Agent Ops source and documentation", () => {
  assert.equal(allowedFile(".github/agents/agent-budget.mjs"), true);
  assert.equal(allowedFile(".github/agents/README.md"), true);
  assert.equal(allowedFile(".github/agents/tasks.json"), true);
});

test("blocks workflow, deployment, and files outside approved roots", () => {
  assert.equal(allowedFile(".github/workflows/ai-agent-team.yml"), false);
  assert.equal(allowedFile("wrangler.toml"), false);
  assert.equal(allowedFile("supabase/migrations/001_init.sql"), false);
});

test("blocks authentication, session, Supabase, and secret paths", () => {
  assert.equal(allowedFile("src/routes/auth.tsx"), false);
  assert.equal(allowedFile("src/routes/_authenticated/account.tsx"), false);
  assert.equal(allowedFile("src/lib/supabase-client.ts"), false);
  assert.equal(allowedFile("src/lib/session-store.ts"), false);
  assert.equal(allowedFile("src/lib/authenticated-service.ts"), false);
  assert.equal(allowedFile("src/lib/ai.server.ts"), false);
  assert.equal(allowedFile("src/secrets/config.json"), false);
});

test("blocks generated route, type, and build artifacts", () => {
  assert.equal(allowedFile("src/routeTree.gen.ts"), false);
  assert.equal(allowedFile("src/worker-configuration.d.ts"), false);
  assert.equal(allowedFile("src/generated/api.ts"), false);
  assert.equal(allowedFile("src/lib/client.generated.ts"), false);
});

test("blocks internal failure checkpoints and unsafe file extensions", () => {
  assert.equal(allowedFile(".github/agents/agent-error.json"), false);
  assert.equal(allowedFile("src/components/widget.exe"), false);
});

test("blocks traversal, absolute paths, and Windows separators", () => {
  assert.equal(allowedFile("../src/app.tsx"), false);
  assert.equal(allowedFile("src/../.github/workflows/ci.yml"), false);
  assert.equal(allowedFile("/src/app.tsx"), false);
  assert.equal(allowedFile("src\\app.tsx"), false);
});
