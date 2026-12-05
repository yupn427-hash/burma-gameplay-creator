import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const codeownersPath = path.join(process.cwd(), ".github/CODEOWNERS");

test("CODEOWNERS exists, has owners, and covers sensitive paths", () => {
  const text = fs.readFileSync(codeownersPath, "utf8");
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  assert.ok(lines.length > 0, "CODEOWNERS must contain at least one rule");

  const patterns = [];
  for (const line of lines) {
    const parts = line.split(/\s+/);
    assert.ok(parts.length >= 2, "CODEOWNERS rule is missing an owner: " + line);
    assert.ok(parts[0] === "*" || parts[0].startsWith("/"), "CODEOWNERS pattern must be absolute or *: " + line);
    for (const owner of parts.slice(1)) {
      assert.match(owner, /^@[A-Za-z0-9][A-Za-z0-9-]*$/, "invalid CODEOWNERS owner: " + owner);
    }
    patterns.push(parts[0]);
  }

  for (const required of [
    "*",
    "/.github/",
    "/.github/agents/",
    "/.github/workflows/",
    "/src/routes/_authenticated/",
    "/src/routes/api.*",
    "/src/hooks/use-auth.ts",
    "/src/integrations/supabase/",
    "/src/lib/services.ts"
  ]) {
    assert.ok(patterns.includes(required), "missing CODEOWNERS pattern: " + required);
  }
});
