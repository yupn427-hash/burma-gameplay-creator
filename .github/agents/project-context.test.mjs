import test from "node:test";
import assert from "node:assert/strict";
import { formatProjectContext, selectProjectContextFiles, selectRequiredTaskContextFiles, summarizeLargeTestFile } from "./project-context.mjs";

test("prioritizes the current project charter and runtime manifest over historical README context", () => {
  const selected = selectProjectContextFiles([
    "src/routes/index.tsx",
    ".github/agents/tasks.json",
    ".github/agents/PROJECT.md",
    ".github/agents/specialist-registry.json",
    ".github/workflows/ci.yml",
    "README.md",
    "package.json",
    "package.json",
    "src/lib/auth.server.ts",
    "src/routes/subtitle-studio.tsx",
    ".env.production",
    "node_modules/pkg/index.js",
  ]);
  assert.deepEqual(selected, [
    ".github/agents/PROJECT.md",
    ".github/agents/specialist-registry.json",
    "package.json",
    "src/routes/index.tsx",
    ".github/workflows/ci.yml",
    ".github/agents/tasks.json",
    "README.md",
  ]);
});

test("includes nested application routes and components while excluding protected integration paths", () => {
  const selected = selectProjectContextFiles([
    "src/routes/_authenticated/account.tsx",
    "src/components/app/AppShell.tsx",
    "src/components/ui/button.tsx",
    "src/integrations/supabase/client.ts",
    "src/server.ts",
    "src/styles.css",
  ]);
  assert.deepEqual(selected, [
    "src/components/app/AppShell.tsx",
    "src/components/ui/button.tsx",
    "src/routes/_authenticated/account.tsx",
    "src/styles.css",
  ]);
});

test("includes project test files and safe top-level runtime contracts", () => {
  const selected = selectProjectContextFiles([
    "src/test/app-routing.test.tsx",
    "src/server.test.ts",
    "src/router.tsx",
    "src/integrations/supabase/client.ts",
    "src/generated/ai-gateway/models.d.ts",
  ]);
  assert.deepEqual(selected, [
    "src/router.tsx",
    "src/server.test.ts",
    "src/test/app-routing.test.tsx",
  ]);
});

test("prioritizes application implementation over unrelated Agent Ops files", () => {
  const selected = selectProjectContextFiles([
    ".github/agents/a-agent.mjs",
    "src/routes/voiceover.tsx",
    "src/components/app/nav.ts",
    "package.json",
  ]);
  assert.deepEqual(selected, [
    "package.json",
    "src/components/app/nav.ts",
    "src/routes/voiceover.tsx",
    ".github/agents/a-agent.mjs",
  ]);
});

test("does not require complete context for files explicitly protected by the task", () => {
  const task = [
    "Inspect .github/agents/project-context.mjs and its tests.",
    "Do not modify .github/agents/gemini-broker.mjs or .github/agents/gemini-broker-runtime.mjs.",
  ].join("\n");
  assert.deepEqual(
    selectRequiredTaskContextFiles(task, [
      ".github/agents/project-context.mjs",
      ".github/agents/gemini-broker.mjs",
      ".github/agents/gemini-broker-runtime.mjs",
    ]),
    [".github/agents/project-context.mjs"],
  );
});

test("keeps positive task file references as required context", () => {
  assert.deepEqual(
    selectRequiredTaskContextFiles(
      "Read .github/agents/project-context.mjs and .github/agents/project-context.test.mjs.",
      [".github/agents/project-context.mjs", ".github/agents/project-context.test.mjs"],
    ),
    [".github/agents/project-context.mjs", ".github/agents/project-context.test.mjs"],
  );
});

test("selection is deterministic and respects the file limit", () => {
  const files = ["src/routes/z.tsx", "src/lib/a.ts", "README.md", "package.json"];
  assert.deepEqual(selectProjectContextFiles(files, 2), ["package.json", "src/lib/a.ts"]);
  assert.deepEqual(selectProjectContextFiles(files, 4), selectProjectContextFiles([...files].reverse(), 4));
});

test("excludes protected Gemini Broker implementation files even when a task references them", () => {
  const protectedFiles = [
    ".github/agents/gemini-broker.mjs",
    ".github/agents/gemini-broker-runtime.mjs",
  ];
  const selected = selectProjectContextFiles([
    ".github/agents/PROJECT.md",
    "package.json",
    ...protectedFiles,
  ], 90, protectedFiles);
  assert.deepEqual(selected, [
    ".github/agents/PROJECT.md",
    "package.json",
  ]);
});

test("prioritizes exact task-referenced files ahead of general context", () => {
  const target = ".github/agents/issue-trigger-policy.test.mjs";
  const selected = selectProjectContextFiles([
    "README.md",
    ".github/agents/a-agent.mjs",
    target,
    ".github/agents/z-agent.mjs",
  ], 3, [target]);
  assert.deepEqual(selected, [target, ".github/agents/a-agent.mjs", ".github/agents/z-agent.mjs"]);
});

test("formats bounded context and marks non-required files that are truncated", () => {
  const context = formatProjectContext([
    { path: "package.json", content: "1234567890" },
    { path: "README.md", content: "should not fit" },
  ], { maxFileChars: 6, maxTotalChars: 40 });
  assert.match(context, /package.json/);
  assert.match(context, /123456/);
  assert.match(context, /truncated/);
  assert.ok(context.length <= 40);
});

test("includes complete required task files even when they exceed the legacy per-file budget", () => {
  const source = "const completeSource = true;\n".repeat(250);
  const context = formatProjectContext([
    { path: ".github/agents/issue-trigger-policy.test.mjs", content: source },
    { path: "README.md", content: "general context" },
  ], {
    maxFileChars: 12000,
    maxTotalChars: 14000,
    requiredFullPaths: [".github/agents/issue-trigger-policy.test.mjs"],
  });
  assert.ok(context.includes(source));
  assert.doesNotMatch(context, /truncated/);
});

test("fails closed when a required task file is missing or would be truncated", () => {
  const target = ".github/agents/issue-trigger-policy.test.mjs";
  assert.throws(() => formatProjectContext([], { requiredFullPaths: [target] }), /could not be read/);
  assert.throws(() => formatProjectContext([
    { path: target, content: "x".repeat(20) },
  ], { maxFileChars: 10, requiredFullPaths: [target] }), /exceeds the complete-file context limit/);
  assert.throws(() => formatProjectContext([
    { path: target, content: "x".repeat(20) },
  ], { maxFileChars: 30, maxTotalChars: 10, requiredFullPaths: [target] }), /does not fit/);
});

test("rejects invalid limits and malformed input collections", () => {
  assert.throws(() => selectProjectContextFiles("not-an-array"), /array/);
  assert.throws(() => selectProjectContextFiles([], 0), /limit/);
  assert.throws(() => selectProjectContextFiles([], 90, "bad"), /array/);
  assert.throws(() => formatProjectContext({}, {}), /array/);
  assert.throws(() => formatProjectContext([], { maxTotalChars: 0 }), /limits/);
});


test("summarizes oversized required test files using the first 200 lines and test outline", () => {
  const source = [
    ...Array.from({ length: 205 }, (_, index) => "const setupLine" + index + " = " + index + ";"),
    "function restoreProjectAudio() {}",
    "it(\"restores audio for the selected project\", () => {});",
    "describe(\"waveform loading\", () => {});",
  ].join("\n");
  const summary = summarizeLargeTestFile(source, { maxChars: 12000, maxLines: 200 });
  assert.match(summary, /first 200 lines/);
  assert.match(summary, /setupLine199/);
  assert.doesNotMatch(summary, /setupLine200/);
  assert.match(summary, /restoreProjectAudio/);
  assert.match(summary, /restores audio for the selected project/);
  assert.match(summary, /waveform loading/);
});

test("falls back to a test-file outline when the first 200 lines exceed the context budget", () => {
  const source = [
    "function loadProjectAudio() {}",
    "it(\"does not leak project audio\", () => {});",
    "const oversizedLine = \"" + "x".repeat(15000) + "\";",
  ].join("\n");
  const summary = summarizeLargeTestFile(source, { maxChars: 500, maxLines: 200 });
  assert.match(summary, /TEST FILE OUTLINE/);
  assert.match(summary, /loadProjectAudio/);
  assert.match(summary, /does not leak project audio/);
  assert.doesNotMatch(summary, /oversizedLine/);
  assert.ok(summary.length <= 500);
});

test("does not fail formatting when an oversized required test file needs a summary", () => {
  const source = "it(\"keeps the selected project isolated\", () => {});\n" + "x".repeat(13000);
  const context = formatProjectContext([
    { path: "src/routes/voiceover.test.tsx", content: source },
  ], {
    maxFileChars: 12000,
    maxTotalChars: 14000,
    requiredFullPaths: ["src/routes/voiceover.test.tsx"],
  });
  assert.match(context, /keeps the selected project isolated/);
  assert.doesNotMatch(context, /x{1000}/);
});
