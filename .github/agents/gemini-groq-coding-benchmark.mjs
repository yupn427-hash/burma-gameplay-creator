import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { validateUnifiedPatch } from "./recovery-patch-validation.mjs";

const PROVIDERS = {
  gemini: {
    model: "gemini-3.8-flash",
    token: () => process.env.GEMINI_API_KEY,
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
  },
  groq: {
    model: "openai/gpt-oss-120b",
    token: () => process.env.GROQ_API_KEY,
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
  },
};

const TASKS = [
  {
    id: "normalize-tags",
    file: "src/normalize-tags.mjs",
    testFile: "tests/normalize-tags.test.mjs",
    source: 'export function normalizeTags(input) {\n  return input.map((tag) => tag.toLowerCase());\n}\n',
    instruction: "Implement normalizeTags(input): trim each string, lowercase it, remove empty strings, deduplicate, and sort alphabetically. Preserve the exported function name and return a string array.",
    tests: `import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTags } from "../src/normalize-tags.mjs";
test("normalizes, removes empty values, deduplicates and sorts", () => {
  assert.deepEqual(normalizeTags([" Beta ", "alpha", "beta", "", " ALPHA "]), ["alpha", "beta"]);
});
test("handles empty input", () => {
  assert.deepEqual(normalizeTags([]), []);
});
`,
  },
  {
    id: "parse-positive-integer",
    file: "src/parse-positive-integer.mjs",
    testFile: "tests/parse-positive-integer.test.mjs",
    source: 'export function parsePositiveInteger(value) {\n  const parsed = Number(value);\n  return parsed || null;\n}\n',
    instruction: "Implement parsePositiveInteger(value): accept a positive safe integer number or a trimmed string containing only decimal digits that parses to a positive safe integer. Return null for zero, negatives, decimals, empty strings, signs, non-numeric values, unsafe integers, NaN and Infinity.",
    tests: `import test from "node:test";
import assert from "node:assert/strict";
import { parsePositiveInteger } from "../src/parse-positive-integer.mjs";
test("accepts positive safe integer numbers and digit strings", () => {
  assert.equal(parsePositiveInteger(12), 12);
  assert.equal(parsePositiveInteger(" 42 "), 42);
});
test("rejects zero, negatives, decimals, signs and invalid values", () => {
  for (const value of [0, -1, 1.5, "0", "-2", "+2", "2.5", "", "abc", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(parsePositiveInteger(value), null);
  }
});
`,
  },
  {
    id: "summarize-scores",
    file: "src/summarize-scores.mjs",
    testFile: "tests/summarize-scores.test.mjs",
    source: 'export function summarizeScores(values) {\n  return { count: values.length, average: 0, min: 0, max: 0 };\n}\n',
    instruction: "Implement summarizeScores(values): for a non-empty array of finite numbers return {count, average, min, max}; for an empty array return {count:0, average:0, min:0, max:0}. Do not mutate the input.",
    tests: `import test from "node:test";
import assert from "node:assert/strict";
import { summarizeScores } from "../src/summarize-scores.mjs";
test("computes count, average, minimum and maximum", () => {
  const input = [10, 2, 8];
  assert.deepEqual(summarizeScores(input), { count: 3, average: 20 / 3, min: 2, max: 10 });
  assert.deepEqual(input, [10, 2, 8]);
});
test("returns zero summary for empty input", () => {
  assert.deepEqual(summarizeScores([]), { count: 0, average: 0, min: 0, max: 0 });
});
`,
  },
];

const SYSTEM = [
  "You are a senior software engineer in a controlled coding benchmark.",
  "Return exactly one JSON object with string keys patch and summary.",
  "patch must be a complete unified Git diff with diff --git, ---/+++, and numbered @@ hunk headers.",
  "Modify only the single allowlisted target file. Do not modify tests or add files.",
  "Use only the supplied current source as the patch base. Do not return Markdown fences.",
].join("\n");

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 30000 });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, stdout: result.stdout || "", stderr: result.stderr || "" };
}

async function requestModel(provider, task, source, diagnostic = "") {
  const config = PROVIDERS[provider];
  const userPrompt = [
    "CODING TASK: " + task.instruction,
    "ALLOWLIST: " + task.file,
    "CURRENT SOURCE FILE (" + task.file + "):",
    source,
    diagnostic ? "PREVIOUS ATTEMPT DIAGNOSTIC:\n" + diagnostic + "\nGenerate a complete replacement patch against the current source above." : "",
  ].filter(Boolean).join("\n\n");
  const headers = { "content-type": "application/json" };
  let body;
  if (provider === "gemini") {
    headers["x-goog-api-key"] = config.token();
    body = {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: "application/json", maxOutputTokens: 4096 },
    };
  } else {
    headers.authorization = "Bearer " + config.token();
    body = {
      model: config.model,
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: userPrompt }],
      temperature: 0.1,
      reasoning_effort: "medium",
      max_completion_tokens: 4096,
      response_format: { type: "json_object" },
    };
  }
  const response = await fetch(config.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  const raw = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = provider === "gemini" ? raw?.error?.message : raw?.error?.message || raw?.message;
    throw new Error(provider + " HTTP " + response.status + ": " + String(message || "request failed").slice(0, 300));
  }
  const content = provider === "gemini"
    ? raw?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || ""
    : raw?.choices?.[0]?.message?.content || "";
  let parsed;
  try { parsed = JSON.parse(content); }
  catch { throw new Error("Provider returned invalid JSON."); }
  if (!parsed || typeof parsed.patch !== "string" || typeof parsed.summary !== "string") {
    throw new Error("Provider response must contain string patch and summary fields.");
  }
  return parsed;
}

async function createFixture(root, task) {
  await fs.mkdir(path.join(root, path.dirname(task.file)), { recursive: true });
  await fs.mkdir(path.join(root, path.dirname(task.testFile)), { recursive: true });
  await fs.writeFile(path.join(root, task.file), task.source);
  await fs.writeFile(path.join(root, task.testFile), task.tests);
  const commands = [
    ["init", "-q"],
    ["config", "user.name", "Agent Benchmark"],
    ["config", "user.email", "benchmark@example.invalid"],
    ["add", task.file, task.testFile],
    ["commit", "-q", "-m", "benchmark baseline"],
  ];
  for (const args of commands) {
    const result = run("git", args, root);
    if (result.status !== 0) throw new Error("Fixture git command failed: " + result.stderr);
  }
  return run("git", ["rev-parse", "HEAD"], root).stdout.trim();
}

async function evaluateTask(provider, task, baselineDir, baselineSha) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "agent-llm-benchmark-" + provider + "-"));
  await fs.rm(work, { recursive: true, force: true });
  await fs.cp(baselineDir, work, { recursive: true });
  const sourcePath = path.join(work, task.file);
  const baseSource = await fs.readFile(sourcePath, "utf8");
  let retryCount = 0;
  let firstApplySuccess = false;
  let firstTestPass = false;
  let finalApplySuccess = false;
  let finalTestPass = false;
  let lastDiagnostic = "";
  let failure = null;
  let summary = "";

  try {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      finalApplySuccess = false;
      finalTestPass = false;
      const currentSource = await fs.readFile(sourcePath, "utf8");
      let generated;
      try {
        generated = await requestModel(provider, task, currentSource, lastDiagnostic);
        summary = generated.summary;
        const validated = validateUnifiedPatch(generated.patch, [task.file]);
        const patchPath = path.join(work, "candidate.patch");
        await fs.writeFile(patchPath, validated.patch);
        const check = run("git", ["apply", "--check", patchPath], work);
        if (check.status !== 0) throw new Error("git apply --check failed: " + (check.stderr || check.stdout).slice(0, 1200));
        if (attempt === 1) firstApplySuccess = true;
        const apply = run("git", ["apply", patchPath], work);
        if (apply.status !== 0) throw new Error("git apply failed: " + (apply.stderr || apply.stdout).slice(0, 1200));
        finalApplySuccess = true;
        const changed = run("git", ["diff", "--name-only"], work).stdout.trim().split(/\r?\n/).filter(Boolean);
        if (changed.length !== 1 || changed[0] !== task.file) throw new Error("Applied paths do not exactly match the target allowlist.");
        const tests = run(process.execPath, ["--test", task.testFile], work);
        const passed = tests.status === 0;
        if (attempt === 1) firstTestPass = passed;
        finalTestPass = passed;
        if (passed) break;
        throw new Error("Acceptance tests failed: " + (tests.stdout + "\n" + tests.stderr).slice(-1800));
      } catch (error) {
        failure = String(error?.message || error).slice(0, 2200);
        if (attempt === 2) break;
        retryCount = 1;
        lastDiagnostic = failure;
        run("git", ["reset", "--hard", baselineSha], work);
        run("git", ["clean", "-fd"], work);
        const restored = await fs.readFile(sourcePath, "utf8");
        if (restored !== baseSource) throw new Error("Benchmark source reset did not restore the exact baseline.");
      }
    }
  } catch (error) {
    failure = String(error?.message || error).slice(0, 2200);
  }

  const result = {
    provider,
    model: PROVIDERS[provider].model,
    task_id: task.id,
    baseline_sha: baselineSha,
    attempts: retryCount + 1,
    retry_count: retryCount,
    retried: retryCount > 0,
    first_patch_apply_success: firstApplySuccess,
    first_test_pass: firstTestPass,
    final_patch_apply_success: finalApplySuccess,
    final_test_pass: finalTestPass,
    passed: finalApplySuccess && finalTestPass,
    summary,
    error: failure && !finalTestPass ? failure : null,
  };
  await fs.rm(work, { recursive: true, force: true });
  return result;
}

const results = [];
const skipped = [];
for (const provider of ["gemini", "groq"]) {
  if (!PROVIDERS[provider].token()) skipped.push(provider);
}
if (skipped.length) {
  throw new Error("Both GEMINI_API_KEY and GROQ_API_KEY are required for a fair head-to-head benchmark. Missing: " + skipped.join(", "));
}

for (const task of TASKS) {
  const baselineDir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-benchmark-baseline-"));
  try {
    const baselineSha = await createFixture(baselineDir, task);
    for (const provider of ["gemini", "groq"]) {
      console.log("Benchmarking " + provider + " on " + task.id + " at baseline " + baselineSha);
      results.push(await evaluateTask(provider, task, baselineDir, baselineSha));
    }
  } finally {
    await fs.rm(baselineDir, { recursive: true, force: true });
  }
}

const providers = ["gemini", "groq"].map((provider) => {
  const rows = results.filter((row) => row.provider === provider);
  const count = rows.length;
  return {
    provider,
    model: PROVIDERS[provider].model,
    task_count: count,
    patch_apply_success_rate: count ? rows.filter((row) => row.final_patch_apply_success).length / count : 0,
    first_attempt_patch_apply_success_rate: count ? rows.filter((row) => row.first_patch_apply_success).length / count : 0,
    test_pass_rate: count ? rows.filter((row) => row.final_test_pass).length / count : 0,
    first_attempt_test_pass_rate: count ? rows.filter((row) => row.first_test_pass).length / count : 0,
    retry_rate: count ? rows.filter((row) => row.retried).length / count : 0,
    total_retries: rows.reduce((sum, row) => sum + row.retry_count, 0),
  };
});
const report = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  benchmark: "Gemini vs Groq; identical three coding tasks and identical per-task Git baseline commits; one bounded retry per task; isolated temporary Git repositories; Node built-in acceptance tests.",
  providers,
  results,
};
const output = process.env.BENCHMARK_OUTPUT || "/tmp/gemini-groq-coding-benchmark.json";
await fs.writeFile(output, JSON.stringify(report, null, 2) + "\n");
const markdown = [
  "# Gemini vs Groq Coding Benchmark",
  "",
  "Generated: " + report.generated_at,
  "",
  "| Provider | Model | Patch apply success | First apply | Test pass | First test | Retry rate | Retries |",
  "|---|---|---:|---:|---:|---:|---:|---:|",
  ...providers.map((row) => "| " + [row.provider, row.model, row.patch_apply_success_rate, row.first_attempt_patch_apply_success_rate, row.test_pass_rate, row.first_attempt_test_pass_rate, row.retry_rate, row.total_retries].join(" | ") + " |"),
  "",
  "| Provider | Task | Baseline SHA | Attempts | Apply | Test | Error |",
  "|---|---|---|---:|---:|---:|---|",
  ...results.map((row) => "| " + [row.provider, row.task_id, row.baseline_sha, row.attempts, row.final_patch_apply_success ? "pass" : "fail", row.final_test_pass ? "pass" : "fail", (row.error || "").replaceAll("|", "/").replaceAll("\n", " ").slice(0, 240)].join(" | ") + " |"),
  "",
  "No provider was silently substituted. Each provider received the same task text and a clean copy of the same baseline commit. A retry resets the working tree to that baseline and supplies the failure diagnostic with freshly read source.",
  "",
].join("\n");
await fs.writeFile(output.replace(/\.json$/, ".md"), markdown);
if (providers.some((row) => row.task_count !== TASKS.length)) process.exitCode = 1;
