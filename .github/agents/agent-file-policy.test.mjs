import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_ALLOWED_ROOTS,
  filterAllowedAgentPaths,
  isAllowedAgentPath,
  validateAgentPathList,
} from "./agent-file-policy.mjs";

test("allows safe application, test, documentation, tooling and Agent-owned paths", () => {
  for (const path of [
    "src/routes/voiceover.tsx",
    "src/routes/voiceover.test.tsx",
    "docs/architecture.md",
    "scripts/quality-check.mjs",
    "e2e/voiceover.spec.ts",
    "public/icons/app.svg",
    "tests/agent-contract.test.mjs",
    "tools/repository-audit.mjs",
    "scripts/setup.sh",
    "public/index.html",
    "public/icons/logo.svg",
    "docs/external.xml",
    ".github/agents/agent-file-policy.mjs",
    ".github/agents/prompts/architect.md",
  ]) {
    assert.equal(isAllowedAgentPath(path), true, path);
  }
  assert.ok(AGENT_ALLOWED_ROOTS.includes(".github/agents/"));
});

test("rejects workflows, deployment, dependencies, secrets, auth and data-layer boundaries", () => {
  for (const path of [
    ".github/workflows/ai-agent-team.yml",
    ".github/actions/deploy/action.yml",
    "package.json",
    "package-lock.json",
    "bun.lock",
    "src/routes/auth.ts",
    "src/routes/api.auth.ts",
    "src/integrations/supabase/client.ts",
    "src/routes/api.database.ts",
    "supabase/migrations/001_init.sql",
    "src/config/.env.production",
    "docs/secrets.md",
    "scripts/deploy-worker.sh",
    "scripts/cloudflare-release.mjs",
    "src/routeTree.gen.ts",
    "public/logo.png",
  ]) {
    assert.equal(isAllowedAgentPath(path), false, path);
  }
});

test("rejects traversal, absolute paths, backslashes, null bytes and empty segments", () => {
  for (const path of [
    "/src/routes/index.ts",
    "src/../package.json",
    "src/routes\\index.ts",
    "src//routes/index.ts",
    "src/./routes/index.ts",
    "src/routes/\u0000index.ts",
  ]) {
    assert.equal(isAllowedAgentPath(path), false, JSON.stringify(path));
  }
});

test("filters tracked path candidates without inventing new files", () => {
  assert.deepEqual(
    filterAllowedAgentPaths([
      "src/routes/index.ts",
      ".github/workflows/ci.yml",
      "docs/architecture.md",
      "src/routes/index.ts",
      "package.json",
    ]),
    ["docs/architecture.md", "src/routes/index.ts"],
  );
});

test("validates unique tracked paths and rejects missing or protected entries", () => {
  const tracked = ["src/routes/index.ts", "docs/architecture.md"];
  assert.deepEqual(
    validateAgentPathList(["src/routes/index.ts", "docs/architecture.md"], tracked),
    ["src/routes/index.ts", "docs/architecture.md"],
  );
  assert.throws(() => validateAgentPathList(["src/routes/index.ts"], tracked, { min: 2 }), /size limit/);
  assert.throws(() => validateAgentPathList(["src/routes/index.ts", "src/routes/index.ts"], tracked), /duplicate/);
  assert.throws(() => validateAgentPathList([".github/workflows/ci.yml"], tracked), /protected or unsupported/);
  assert.throws(() => validateAgentPathList(["src/new-file.ts"], tracked), /not present in the tracked/);
});
