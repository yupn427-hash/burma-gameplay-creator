import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createManifest,
  isAllowedPatchPath,
  isIgnoredBuildOutput,
  validatePatchIntegrity,
} from "./agent-patch-guard.mjs";

const manifest = (...files) => ({ files });
const file = (name, sha256 = "a".repeat(64)) => ({ path: name, sha256 });

test("allows ordinary source and Agent Ops files", () => {
  assert.equal(isAllowedPatchPath("src/components/ui/button.tsx"), true);
  assert.equal(isAllowedPatchPath("src/styles.css"), true);
  assert.equal(isAllowedPatchPath(".github/agents/agent-budget.mjs"), true);
  assert.equal(isAllowedPatchPath(".github/agents/README.md"), true);
});

test("blocks generated build outputs and the internal failure checkpoint", () => {
  assert.equal(isAllowedPatchPath("src/routeTree.gen.ts"), false);
  assert.equal(isAllowedPatchPath("src/generated/ai-gateway/models.d.ts"), false);
  assert.equal(isAllowedPatchPath("src/worker-configuration.d.ts"), false);
  assert.equal(isAllowedPatchPath(".github/agents/agent-error.json"), false);
  assert.equal(isIgnoredBuildOutput("src/routeTree.gen.ts"), true);
});

test("blocks workflows, traversal, absolute paths, and Windows separators", () => {
  assert.equal(isAllowedPatchPath(".github/workflows/ci.yml"), false);
  assert.equal(isAllowedPatchPath("../src/a.ts"), false);
  assert.equal(isAllowedPatchPath("src/../.github/workflows/ci.yml"), false);
  assert.equal(isAllowedPatchPath("/src/a.ts"), false);
  assert.equal(isAllowedPatchPath("src\\a.ts"), false);
});

test("accepts an unchanged 1-5 file patch", () => {
  const pre = manifest(file("src/components/ui/button.tsx"), file("src/styles.css"));
  const post = manifest(file("src/components/ui/button.tsx"), file("src/styles.css"));
  assert.deepEqual(validatePatchIntegrity({ pre, post }), { ok: true, errors: [] });
});

test("rejects more than five files and disallowed paths", () => {
  const pre = manifest(
    file("src/a.ts"), file("src/b.ts"), file("src/c.ts"),
    file("src/d.ts"), file("src/e.ts"), file("src/f.ts"),
  );
  const result = validatePatchIntegrity({ pre, post: pre });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /1 to 5 files/);

  const disallowed = manifest(file(".github/workflows/ci.yml"));
  assert.equal(validatePatchIntegrity({ pre: disallowed, post: disallowed }).ok, false);
});

test("rejects a validated patch that already contains a generated file", () => {
  const pre = manifest(file("src/routeTree.gen.ts"));
  const result = validatePatchIntegrity({ pre, post: pre });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /Disallowed patch path/);
});

test("rejects a build that modifies or removes a validated file", () => {
  const pre = manifest(file("src/components/ui/button.tsx", "a".repeat(64)));
  const modified = manifest(file("src/components/ui/button.tsx", "b".repeat(64)));
  const modifiedResult = validatePatchIntegrity({ pre, post: modified });
  assert.equal(modifiedResult.ok, false);
  assert.match(modifiedResult.errors.join("\n"), /Build modified a validated file/);

  const removed = validatePatchIntegrity({ pre, post: manifest() });
  assert.equal(removed.ok, false);
  assert.match(removed.errors.join("\n"), /Build removed a validated file/);
});

test("ignores known build-generated additions but rejects unexpected files", () => {
  const pre = manifest(file("src/components/ui/button.tsx"));
  const generated = manifest(
    file("src/components/ui/button.tsx"),
    file("src/routeTree.gen.ts", "c".repeat(64)),
    file("src/generated/api.ts", "d".repeat(64)),
  );
  assert.deepEqual(validatePatchIntegrity({ pre, post: generated }), { ok: true, errors: [] });

  const unexpected = manifest(file("src/components/ui/button.tsx"), file("src/components/Unexpected.tsx"));
  const result = validatePatchIntegrity({ pre, post: unexpected });
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /Build introduced an unvalidated file/);
});

test("rejects symlink files and symlinked parent directories", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-patch-symlink-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "agent-patch-outside-"));
  try {
    fs.mkdirSync(path.join(root, "src"));
    fs.writeFileSync(path.join(outside, "secret.ts"), "do not read");
    fs.symlinkSync(path.join(outside, "secret.ts"), path.join(root, "src", "linked.ts"));
    assert.throws(() => createManifest(root, ["src/linked.ts"]), /Symbolic-link patch paths/);

    fs.rmSync(path.join(root, "src", "linked.ts"));
    fs.rmSync(path.join(root, "src"), { recursive: true, force: true });
    fs.symlinkSync(outside, path.join(root, "src"), "dir");
    assert.throws(() => createManifest(root, ["src/secret.ts"]), /Symbolic-link patch paths/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("createManifest records hashes and deletions", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-patch-guard-"));
  try {
    fs.writeFileSync(path.join(root, "present.ts"), "export const value = 1;\n");
    const result = createManifest(root, ["present.ts", "missing.ts"]);
    assert.equal(result.files.length, 2);
    assert.equal(result.files[0].path, "missing.ts");
    assert.equal(result.files[0].deleted, true);
    assert.equal(result.files[1].path, "present.ts");
    assert.match(result.files[1].sha256, /^[0-9a-f]{64}$/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
