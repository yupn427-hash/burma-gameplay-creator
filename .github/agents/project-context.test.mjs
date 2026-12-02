import test from "node:test";
import assert from "node:assert/strict";
import { formatProjectContext, selectProjectContextFiles } from "./project-context.mjs";

test("selects config and workflow evidence before bounded source context", () => {
  const selected = selectProjectContextFiles([
    "src/routes/index.tsx",
    ".github/agents/tasks.json",
    ".github/workflows/ci.yml",
    "package.json",
    "package.json",
    "src/lib/auth.server.ts",
    "src/routes/subtitle-studio.tsx",
    ".env.production",
    "node_modules/pkg/index.js",
  ]);
  assert.deepEqual(selected, [
    "package.json",
    ".github/workflows/ci.yml",
    ".github/agents/tasks.json",
    "src/routes/index.tsx",
  ]);
});

test("selection is deterministic and respects the file limit", () => {
  const files = ["src/routes/z.tsx", "src/lib/a.ts", "README.md", "package.json"];
  assert.deepEqual(selectProjectContextFiles(files, 2), ["README.md", "package.json"]);
  assert.deepEqual(selectProjectContextFiles(files, 4), selectProjectContextFiles([...files].reverse(), 4));
});

test("formats bounded context and marks truncated files", () => {
  const context = formatProjectContext([
    { path: "package.json", content: "1234567890" },
    { path: "README.md", content: "should not fit" },
  ], { maxFileChars: 6, maxTotalChars: 40 });
  assert.match(context, /package.json/);
  assert.match(context, /123456/);
  assert.match(context, /truncated/);
  assert.ok(context.length <= 40);
});

test("rejects invalid limits and malformed input collections", () => {
  assert.throws(() => selectProjectContextFiles("not-an-array"), /array/);
  assert.throws(() => selectProjectContextFiles([], 0), /limit/);
  assert.throws(() => formatProjectContext({}, {}), /array/);
  assert.throws(() => formatProjectContext([], { maxTotalChars: 0 }), /limits/);
});
