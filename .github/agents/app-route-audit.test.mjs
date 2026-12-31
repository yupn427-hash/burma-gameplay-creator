import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  auditRouteSource,
  isReadOnlyProtectedSubtitlePath,
  runStaticAppAudit,
} from "./app-route-audit.mjs";

test("isReadOnlyProtectedSubtitlePath marks Subtitle Studio and subtitle libs as read-only", () => {
  assert.equal(isReadOnlyProtectedSubtitlePath("src/routes/subtitle-studio.tsx"), true);
  assert.equal(isReadOnlyProtectedSubtitlePath("src/routes/api.subtitle-jobs.ts"), true);
  assert.equal(isReadOnlyProtectedSubtitlePath("src/lib/subtitle-local.ts"), true);
  assert.equal(isReadOnlyProtectedSubtitlePath("src/routes/voiceover.tsx"), false);
});

test("auditRouteSource flags unsafe HTML, native dialogs, and non-16:9 video previews", () => {
  const result = auditRouteSource(
    "src/routes/demo.tsx",
    [
      "export function Demo() {",
      "  window.alert('oops');",
      "  return <div dangerouslySetInnerHTML={{ __html: 'x' }}><video className=\"object-cover\" /></div>;",
      "}",
    ].join("\n"),
  );
  assert.equal(result.read_only_protected, false);
  const categories = new Set(result.findings.map((item) => item.category));
  assert.ok(categories.has("security"));
  assert.ok(categories.has("accessibility"));
  assert.ok(categories.has("media_compliance"));
});

test("auditRouteSource flags Subtitle Studio findings as read-only protected without mutating advice", () => {
  const result = auditRouteSource(
    "src/routes/subtitle-studio.tsx",
    "export default function SubtitleStudio() { return <div><video className=\"aspect-video object-contain\" /></div>; }",
  );
  assert.equal(result.read_only_protected, true);
  assert.ok(result.findings.every((item) => item.read_only_protected === true));
  assert.ok(result.findings.every((item) => item.recommendation.startsWith("READ-ONLY PROTECTED")));
});

test("runStaticAppAudit scans src/routes read-only and skips test files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "app-route-audit-"));
  try {
    await mkdir(join(dir, "src", "routes"), { recursive: true });
    await writeFile(join(dir, "src", "routes", "index.tsx"), "export default () => <h1>Home</h1>;", "utf8");
    await writeFile(join(dir, "src", "routes", "subtitle-studio.tsx"), "export default () => <h1>Subtitles</h1>;", "utf8");
    await writeFile(join(dir, "src", "routes", "index.test.tsx"), "window.alert('ignored');", "utf8");

    const report = await runStaticAppAudit(dir);
    assert.equal(report.mode, "read-only-static");
    assert.equal(report.providerRequired, false);
    assert.equal(report.routesScanned, 2);
    assert.deepEqual(report.protectedRoutes, ["src/routes/subtitle-studio.tsx"]);
    assert.equal(report.severityCounts.critical, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
