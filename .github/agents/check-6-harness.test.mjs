import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const SENTINEL_API_KEY = "CHECK6_FAKE_GEMINI_SENTINEL_NOT_A_REAL_SECRET";
const REPAIR_PATH = "src/check-6-harness-fixture.ts";
const REPAIRED_CONTENT = "export const check6HarnessRepair = true;\n";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AGENTS_SOURCE = path.join(REPO_ROOT, ".github", "agents");

function runGit(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

async function assertNetworkNamespaceIsolated() {
  if (process.platform !== "linux") {
    throw new Error("Check 6 requires a Linux container with outbound networking disabled.");
  }

  const interfaces = await readdir("/sys/class/net");
  assert.deepEqual(
    interfaces.sort(),
    ["lo"],
    "Network isolation failed: only the loopback interface may exist. Run the harness in a container started with --network none.",
  );

  const ipv4Routes = await readFile("/proc/net/route", "utf8");
  const ipv4DefaultRoute = ipv4Routes
    .trim()
    .split("\n")
    .slice(1)
    .some((line) => {
      const fields = line.trim().split(/\s+/);
      return fields.length > 1 && fields[1] === "00000000";
    });
  assert.equal(ipv4DefaultRoute, false, "Network isolation failed: an IPv4 default route is present.");

  const ipv6Routes = await readFile("/proc/net/ipv6_route", "utf8");
  const ipv6DefaultRoute = ipv6Routes
    .trim()
    .split("\n")
    .filter(Boolean)
    .some((line) => {
      const fields = line.trim().split(/\s+/);
      // /proc/net/ipv6_route field 10 (index 9) is the outgoing device name.
      return (
        fields.length >= 10 &&
        fields[0] === "0".repeat(32) &&
        fields[1] === "00" &&
        fields[9] !== "lo"
      );
    });
  assert.equal(ipv6DefaultRoute, false, "Network isolation failed: an IPv6 default route is present.");
}

function buildMockFetchSource() {
  return [
    "const expectedHost = \"generativelanguage.googleapis.com\";",
    "const sentinel = " + JSON.stringify(SENTINEL_API_KEY) + ";",
    "const calls = { debugger: 0, qa: 0, security: 0 };",
    "const forbiddenCredentialNames = Object.keys(process.env).filter((name) => /(API_KEY|TOKEN|SECRET|PASSWORD)/i.test(name) && name !== \"GEMINI_API_KEY\");",
    "if (process.env.GEMINI_API_KEY !== sentinel) throw new Error(\"The child process did not receive the exact fake Gemini sentinel.\");",
    "if (forbiddenCredentialNames.length !== 0) throw new Error(\"Unexpected credential environment variables: \" + forbiddenCredentialNames.join(\", \"));",
    "if (process.env.GROQ_API_KEY || process.env.CLOUDFLARE_AI_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || process.env.GITHUB_TOKEN) throw new Error(\"A real provider or GitHub credential was exposed to the Harness child process.\");",
    "globalThis.fetch = async (input, init = {}) => {",
    "  const requestUrl = input instanceof Request ? input.url : String(input);",
    "  const url = new URL(requestUrl);",
    "  if (url.protocol !== \"https:\" || url.hostname !== expectedHost) throw new Error(\"Check 6 Mock Transport rejected an unapproved network target: \" + url.origin);",
    "  if (init.method !== \"POST\") throw new Error(\"Gemini Mock Transport rejected a non-POST request.\");",
    "  const headers = new Headers(init.headers || {});",
    "  if (headers.get(\"x-goog-api-key\") !== sentinel) throw new Error(\"Gemini request did not contain the fake sentinel API key.\");",
    "  const requestBody = JSON.parse(String(init.body || \"{}\"));",
    "  const systemPrompt = requestBody?.systemInstruction?.parts?.[0]?.text;",
    "  let role;",
    "  let output;",
    "  if (typeof systemPrompt !== \"string\") throw new Error(\"Gemini request omitted its system prompt.\");",
    "  if (systemPrompt.includes(\"Debugger Agent acting in bounded repair mode\")) {",
    "    role = \"debugger\";",
    "    output = { outcome: \"changes\", files: [{ path: " + JSON.stringify(REPAIR_PATH) + ", content: " + JSON.stringify(REPAIRED_CONTENT) + " }], notes: [\"Applied the deterministic Check 6 fixture repair.\"], no_change_evidence: [] };",
    "  } else if (systemPrompt.includes(\"Independent Reviewer performing the QA track\")) {",
    "    role = \"qa\";",
    "    output = { approved: true, findings: [], untested_criteria: [] };",
    "  } else if (systemPrompt.includes(\"Independent Reviewer performing the Security track\")) {",
    "    role = \"security\";",
    "    output = { approved: true, gate: \"PASS\", findings: [] };",
    "  } else {",
    "    throw new Error(\"Check 6 Mock Transport rejected an unexpected Gemini role.\");",
    "  }",
    "  calls[role] += 1;",
    "  return new Response(JSON.stringify({ candidates: [{ finishReason: \"STOP\", content: { parts: [{ text: JSON.stringify(output) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 } }), { status: 200, headers: { \"content-type\": \"application/json\" } });",
    "};",
    "process.argv[2] = \"debug\";",
    "await import(" + JSON.stringify(new URL("./run-agents.mjs", import.meta.url).href) + ");",
    "await import(\"node:fs/promises\").then(({ writeFile }) => writeFile(process.env.CHECK6_MOCK_REPORT_PATH, JSON.stringify(calls), { mode: 0o600 }));",
  ].join("\n");
}

test("Check 6: isolated Debugger and Security Harness; QA runs in a separate workflow job", async (t) => {
  await assertNetworkNamespaceIsolated();

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "check-6-harness-"));
  t.after(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  const fixtureAgents = path.join(tempRoot, ".github", "agents");
  const fixtureSource = path.join(tempRoot, "src");
  await mkdir(fixtureAgents, { recursive: true });
  await mkdir(fixtureSource, { recursive: true });
  await cp(AGENTS_SOURCE, fixtureAgents, { recursive: true });
  await writeFile(path.join(fixtureSource, "check-6-harness-fixture.ts"), "export const check6HarnessRepair = false;\n");

  runGit(["init", "--quiet"], tempRoot);
  runGit(["config", "user.name", "Check 6 Harness"], tempRoot);
  runGit(["config", "user.email", "check-6-harness@example.invalid"], tempRoot);
  runGit(["add", ".github/agents", "src"], tempRoot);
  runGit(["commit", "--quiet", "-m", "Create isolated Check 6 fixture"], tempRoot);
  const baseSha = runGit(["rev-parse", "HEAD"], tempRoot);

  const allowedFilesPath = path.join(tempRoot, "allowed-files.json");
  const failureArtifactPath = path.join(tempRoot, "failure-artifact.json");
  const reviewArtifactPath = path.join(tempRoot, "review-evidence.json");
  const mockReportPath = path.join(tempRoot, "mock-call-report.json");
  const runId = "6000000000";

  await writeFile(allowedFilesPath, JSON.stringify([REPAIR_PATH]), { mode: 0o600 });
  await writeFile(failureArtifactPath, JSON.stringify({
    schema_version: 1,
    failure_stage: "build_typecheck_lint_test",
    base_sha: baseSha,
    run_id: runId,
    run_attempt: 1,
    allowed_files: [REPAIR_PATH],
    failures: ["Synthetic deterministic validation failure for Check 6."],
  }), { mode: 0o600 });

  const safeEnv = {
    PATH: process.env.PATH || "",
    HOME: tempRoot,
    TMPDIR: os.tmpdir(),
    LANG: "C.UTF-8",
    AGENT_TASK: "Repair the synthetic Check 6 validation failure and complete independent QA and Security review.",
    AGENT_BASE_SHA: baseSha,
    AGENT_ATTEMPT_COUNT: "1",
    AGENT_FAILURE_LOG: await readFile(failureArtifactPath, "utf8"),
    AGENT_ALLOWED_REPAIR_FILES_PATH: allowedFilesPath,
    AGENT_REVIEW_PATH: reviewArtifactPath,
    AGENT_PROVIDER: "gemini",
    GEMINI_MODEL: "gemini-3.5-flash-lite",
    GEMINI_API_KEY: SENTINEL_API_KEY,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: "1",
    CHECK6_MOCK_REPORT_PATH: mockReportPath,
  };

  const child = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", buildMockFetchSource()],
    {
      cwd: tempRoot,
      env: safeEnv,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );

  assert.equal(child.error, undefined, child.error?.message || "Harness child process failed to start.");
  assert.equal(child.signal, null, "Harness child process was terminated by a signal.");
  assert.equal(child.status, 0, [
    "Hybrid Debugger Harness did not complete successfully.",
    child.stdout || "",
    child.stderr || "",
  ].join("\n"));

  const mockCalls = JSON.parse(await readFile(mockReportPath, "utf8"));
  assert.deepEqual(mockCalls, { debugger: 1, qa: 0, security: 1 });

  const reviewEvidence = JSON.parse(await readFile(reviewArtifactPath, "utf8"));
  assert.equal(reviewEvidence.review_gate?.passed, true);
  assert.deepEqual(reviewEvidence.review_gate?.blockers, []);
  assert.equal(reviewEvidence.reviewers?.qa, undefined, "QA evidence is produced by the separate qa-review-repaired workflow job.");
  assert.equal(reviewEvidence.reviewers?.security?.approved, true);
  assert.equal(reviewEvidence.reviewers?.security?.gate, "PASS");

  const repairedContent = await readFile(path.join(tempRoot, REPAIR_PATH), "utf8");
  assert.equal(repairedContent, REPAIRED_CONTENT);

  const childOutput = (child.stdout || "") + (child.stderr || "");
  assert.equal(childOutput.includes(SENTINEL_API_KEY), false, "The fake API key appeared in child-process logs.");
  assert.equal(childOutput.includes("GITHUB_TOKEN"), false, "A GitHub token name appeared in child-process logs.");
});
