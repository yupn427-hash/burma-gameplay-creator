import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  callAgentJson,
  buildAgentSourceContext,
  buildCompleteAgentSourceContext,
  validateAgentSourceEdits,
  applyAgentSourceEdits,
  buildAgentUnifiedPatch,
  validateAgentNoChangeEvidence,
  AGENT_TEAM_STRUCTURE,
  callAgentPayload,
  createPeerConsultationRecord,
  describeAgentModelRoute,
  resolveAgentModelRoute,
  validateAgentTeamStructure,
  validateSelfEvolutionProposal,
} from "./agent-intelligence-kernel.mjs";

const GEMINI_KEY = "gemini-secret-test";
const GROQ_KEY = "groq-secret-test";
const CLOUDFLARE_AI_KEY = "cloudflare-ai-secret-test";
const CLOUDFLARE_ACCOUNT = "a".repeat(32);

test("complete source context preserves every source character without an artificial budget", () => {
  const source = Array.from({ length: 320 }, (_, index) =>
    "export const sourceLine" + index + " = \"" + "x".repeat(120) + "\";",
  ).join("\n");
  const context = buildCompleteAgentSourceContext("src/large-agent.mjs", source);
  assert.ok(context.length > 17000);
  assert.ok(context.startsWith("===== COMPLETE SOURCE FILE: src/large-agent.mjs (320 lines) =====\n"));
  assert.ok(context.endsWith(source));
  assert.equal(context.slice(context.indexOf("\n") + 1), source);
});

test("model providers receive no artificial output-token cap when the agent does not set one", async () => {
  const cases = [
    {
      provider: "gemini",
      env: { GEMINI_API_KEY: GEMINI_KEY },
      inspect: (request) => assert.equal(request.generationConfig.maxOutputTokens, undefined),
      response: { candidates: [{ content: { parts: [{ text: "{\"ok\":true}" }] } }] },
    },
    {
      provider: "groq",
      env: { GROQ_API_KEY: GROQ_KEY },
      inspect: (request) => assert.equal(request.max_completion_tokens, undefined),
      response: { choices: [{ message: { content: "{\"ok\":true}" } }] },
    },
    {
      provider: "cloudflare",
      env: { CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY, CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT },
      inspect: (request) => assert.equal(request.max_completion_tokens, undefined),
      response: { choices: [{ message: { content: "{\"ok\":true}" } }] },
    },
  ];
  for (const item of cases) {
    const result = await callAgentJson({
      role: "developer",
      systemPrompt: "Return a JSON object.",
      userPrompt: "Return ok true.",
      env: item.env,
      timeoutMs: 5000,
      fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body);
        item.inspect(request);
        return new Response(JSON.stringify(item.response), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    assert.deepEqual(result.result, { ok: true }, item.provider);
  }
});

test("source context builder preserves complete verbatim source lines in contiguous windows", () => {
  const lines = Array.from({ length: 240 }, (_, index) =>
    "const unrelatedValue" + index + " = \"" + "x".repeat(180) + "\";");
  lines[173] = "const selectedStyle = \"friendly conversational creator\";";
  const source = lines.join("\n");
  const context = buildAgentSourceContext(
    "src/routes/voiceover.tsx",
    source,
    "friendly conversational creator speaking style transcript text",
    2500,
  );
  assert.ok(context.length <= 2500);
  assert.match(context, /BOUNDED SOURCE CONTEXT/);
  assert.match(context, /EXACT SOURCE LINES/);
  assert.match(context, /240 lines/);
  assert.ok(context.includes(lines[173]));
  assert.ok(context.includes(lines[172]));
  assert.doesNotMatch(context, /174: const selectedStyle/);
  assert.doesNotMatch(context, /x{100}\.\.\./);
});

test("source context builder refuses to truncate a source line that cannot fit", () => {
  const source = "x".repeat(12000);
  assert.throws(() => buildAgentSourceContext(
    "src/routes/api.voiceover.ts",
    source,
    "terms absent from source",
    300,
  ), /complete exact source line/);
});

test("source context builder rejects invalid budgets and non-string inputs", () => {
  assert.throws(
    () => buildAgentSourceContext("src/example.ts", "source", "task", 255),
    /inputs are invalid/,
  );
  assert.throws(
    () => buildAgentSourceContext("src/" + "x".repeat(300) + ".ts", "source", "task", 256),
    /header/,
  );
});


test("structured source edits require exact unique source matches and an approved path", () => {
  const source = "const greeting = \"hello world\";\nconst count = 1;\n";
  const allowed = ["src/example.mjs"];
  const readSource = (file) => file === allowed[0] ? source : "";
  const edits = [{ path: allowed[0], find: "const count = 1;", replace: "const count = 2;" }];
  assert.deepEqual(validateAgentSourceEdits(edits, allowed, readSource), edits);
  assert.equal(applyAgentSourceEdits(edits, allowed, readSource).get(allowed[0]),
    "const greeting = \"hello world\";\nconst count = 2;\n");
  assert.throws(() => validateAgentSourceEdits([
    { path: allowed[0], find: "const ", replace: "let " },
  ], allowed, readSource), /invalid path, exact-match string/);
  assert.throws(() => validateAgentSourceEdits([
    { path: "src/other.mjs", find: "const count = 1;", replace: "const count = 2;" },
  ], allowed, readSource), /invalid path/);
  assert.throws(() => validateAgentSourceEdits([
    { path: allowed[0], find: "const count = 1;", replace: "const count = 2;" },
    { path: allowed[0], find: "const count = 1;", replace: "const count = 3;" },
  ], allowed, readSource), /duplicate exact-match/);
});

test("structured edits generate a Git patch that passes check, applies cleanly, and preserves exact output", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "agent-patch-integration-"));
  const allowed = ["src/agent-state.mjs", "src/agent-meta.mjs"];
  const originals = new Map([
    [allowed[0], 'export const status = "pending";\nexport const attempts = 1;\n'],
    [allowed[1], 'export const owner = "agent";\nexport const enabled = false;\n'],
  ]);
  const readSource = (file) => originals.get(file);
  try {
    execFileSync("git", ["init", "--quiet", directory]);
    execFileSync("git", ["-C", directory, "config", "user.name", "Agent Patch Integration Test"]);
    execFileSync("git", ["-C", directory, "config", "user.email", "agent-patch-test@localhost"]);
    for (const file of allowed) {
      const target = join(directory, file);
      fs.mkdirSync(join(directory, "src"), { recursive: true });
      fs.writeFileSync(target, originals.get(file), "utf8");
    }
    execFileSync("git", ["-C", directory, "add", "--", ...allowed]);
    execFileSync("git", ["-C", directory, "commit", "--quiet", "-m", "Fixture baseline"]);

    assert.throws(() => validateAgentSourceEdits([
      { path: allowed[0], find: "export const", replace: "export let" },
    ], allowed, readSource), /exactly once/);

    const built = buildAgentUnifiedPatch([
      { path: allowed[0], find: "export const attempts = 1;", replace: "export const attempts = 2;" },
      { path: allowed[1], find: "export const enabled = false;", replace: "export const enabled = true;" },
    ], allowed, readSource);
    assert.deepEqual(built.paths, allowed.slice().sort());
    assert.match(built.patch, /^diff --git a\/src\/agent-state\.mjs b\/src\/agent-state\.mjs/m);
    assert.match(built.patch, /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m);
    assert.match(built.patch, /-export const attempts = 1;/);
    assert.match(built.patch, /\+export const attempts = 2;/);

    const patchPath = join(directory, "generated.patch");
    fs.writeFileSync(patchPath, built.patch, "utf8");
    execFileSync("git", ["-C", directory, "apply", "--check", "--recount", patchPath]);
    execFileSync("git", ["-C", directory, "apply", "--recount", patchPath]);
    assert.equal(fs.readFileSync(join(directory, allowed[0]), "utf8"),
      'export const status = "pending";\nexport const attempts = 2;\n');
    assert.equal(fs.readFileSync(join(directory, allowed[1]), "utf8"),
      'export const owner = "agent";\nexport const enabled = true;\n');
    assert.deepEqual(
      execFileSync("git", ["-C", directory, "diff", "--name-only"], { encoding: "utf8" }).trim().split("\n").sort(),
      allowed.slice().sort(),
    );
    execFileSync("git", ["-C", directory, "diff", "--check"]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("no-change outcomes require exact quotes from allowed source files for every acceptance criterion", () => {
  const source = "expect(requestBody.contents[0].parts[0].text).toBe(script);\nexpect(requestBody.contents[0].parts[0].speechMetadata.style).toEqual({ style });";
  const result = {
    no_change: true,
    patch: "",
    evidence: [
      {
        path: "src/routes/api.voiceover.test.ts",
        quote: "expect(requestBody.contents[0].parts[0].text).toBe(script);",
      },
      {
        path: "src/routes/api.voiceover.test.ts",
        quote: "expect(requestBody.contents[0].parts[0].speechMetadata.style).toEqual({ style });",
      },
    ],
  };
  const evidence = validateAgentNoChangeEvidence(
    result,
    ["src/routes/api.voiceover.test.ts"],
    2,
    (file) => file === "src/routes/api.voiceover.test.ts" ? source : "",
  );
  assert.equal(evidence.length, 2);
  assert.equal(evidence[0].path, "src/routes/api.voiceover.test.ts");
});

test("no-change outcomes reject missing, fabricated, duplicate, and out-of-allowlist evidence", () => {
  const allowed = ["src/routes/api.voiceover.test.ts"];
  const source = "expect(requestBody.contents[0].parts[0].text).toBe(script);";
  const readSource = () => source;
  const validEvidence = {
    path: allowed[0],
    quote: "expect(requestBody.contents[0].parts[0].text).toBe(script);",
  };
  const valid = { no_change: true, patch: "", evidence: [validEvidence] };
  assert.throws(
    () => validateAgentNoChangeEvidence({ ...valid, evidence: [] }, allowed, 1, readSource),
    /evidence contract/,
  );
  assert.throws(
    () => validateAgentNoChangeEvidence({ ...valid, evidence: [{ ...validEvidence, quote: "this exact quote is not present in source" }] }, allowed, 1, readSource),
    /exactly match/,
  );
  assert.throws(
    () => validateAgentNoChangeEvidence({ ...valid, evidence: [{ ...validEvidence, path: "src/other.ts" }] }, allowed, 1, readSource),
    /invalid path/,
  );
  assert.throws(
    () => validateAgentNoChangeEvidence({ ...valid, evidence: [validEvidence, validEvidence] }, allowed, 2, readSource),
    /duplicate quote/,
  );
  assert.throws(
    () => validateAgentNoChangeEvidence({ ...valid, patch: "diff --git ..." }, allowed, 1, readSource),
    /evidence contract/,
  );
});

test("coding roles try free Gemini Flash models before Groq", () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  assert.deepEqual(describeAgentModelRoute(routes), [
    { provider: "gemini", model: "gemini-3.8-flash" },
    { provider: "gemini", model: "gemini-3.5-flash-lite" },
    { provider: "gemini", model: "gemini-3.1-flash-lite" },
    { provider: "groq", model: "openai/gpt-oss-120b" },
  ]);
});

test("QA and Security prioritize independent Groq, retain Gemini and use Cloudflare last", () => {
  for (const role of ["qa", "security", "peer_consultation"]) {
    const routes = resolveAgentModelRoute(role, {
      GEMINI_API_KEY: GEMINI_KEY,
      GROQ_API_KEY: GROQ_KEY,
      CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
      CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
    });
    assert.deepEqual(describeAgentModelRoute(routes), [
      { provider: "groq", model: "openai/gpt-oss-120b" },
      { provider: "gemini", model: "gemini-3.8-flash" },
      { provider: "gemini", model: "gemini-3.5-flash-lite" },
      { provider: "gemini", model: "gemini-3.1-flash-lite" },
      { provider: "cloudflare", model: "@cf/zai-org/glm-4.7-flash" },
    ]);
  }
});

test("secondary peer consultation prioritizes Gemini, Groq second and Cloudflare last", () => {
  const routes = resolveAgentModelRoute("peer_consultation_secondary", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
    CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
    CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
  });
  assert.equal(routes[0].provider, "gemini");
  assert.equal(routes[1].provider, "gemini");
  assert.equal(routes[2].provider, "gemini");
  assert.equal(routes[3].provider, "groq");
  assert.equal(routes[4].provider, "cloudflare");
});

test("Cloudflare is omitted without its dedicated AI token and valid account ID", () => {
  assert.throws(() => resolveAgentModelRoute("release", {
    CLOUDFLARE_API_TOKEN: "deployment-token",
    CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
  }), /No free-tier model credentials/);
  assert.throws(() => resolveAgentModelRoute("release", {
    CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
  }), /No free-tier model credentials/);
  const routes = resolveAgentModelRoute("release", {
    CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
    CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
  });
  assert.deepEqual(describeAgentModelRoute(routes), [
    { provider: "cloudflare", model: "@cf/zai-org/glm-4.7-flash" },
  ]);
});

test("unknown roles and missing provider credentials fail closed", () => {
  assert.throws(() => resolveAgentModelRoute("root", {}), /Unknown Agent intelligence role/);
  assert.throws(() => resolveAgentModelRoute("developer", {}), /No free-tier model credentials/);
});

test("route descriptions never expose provider credentials or account identifiers", () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
    CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
    CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
  });
  const description = JSON.stringify(describeAgentModelRoute(routes));
  assert.equal(description.includes(GEMINI_KEY), false);
  assert.equal(description.includes(GROQ_KEY), false);
  assert.equal(description.includes(CLOUDFLARE_AI_KEY), false);
  assert.equal(description.includes(CLOUDFLARE_ACCOUNT), false);
});

test("callAgentJson falls back from Groq to Gemini and returns provider metadata", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("api.groq.com")) {
      return new Response(JSON.stringify({ error: { message: "rate limited" } }), {
        status: 429,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({
      candidates: [{
        finishReason: "STOP",
        content: { parts: [{ text: JSON.stringify({ approved: true }) }] },
      }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const response = await callAgentJson({
    role: "security",
    systemPrompt: "Return a JSON verdict.",
    userPrompt: "Review this safe patch.",
    env: { GROQ_API_KEY: GROQ_KEY, GEMINI_API_KEY: GEMINI_KEY },
    fetchImpl,
    timeoutMs: 5000,
  });
  assert.deepEqual(response.result, { approved: true });
  assert.equal(response.provider, "gemini");
  assert.equal(response.model, "gemini-3.8-flash");
  assert.equal(response.attempts, 2);
  assert.equal(response.fallback_used, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.includes("api.groq.com"), true);
  assert.equal(calls[1].url.includes("gemini-3.8-flash"), true);
});

test("Gemini 429 rotates to the next free Gemini model before Groq", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Return a successful result.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("gemini-3.8-flash")) {
        return new Response(JSON.stringify({ error: { message: "quota exhausted" } }), {
          status: 429, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.deepEqual(response.result, { ok: true });
  assert.equal(response.provider, "gemini");
  assert.equal(response.model, "gemini-3.5-flash-lite");
  assert.equal(response.attempts, 2);
  assert.equal(response.fallback_used, true);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /gemini-3\.8-flash/);
  assert.match(calls[1], /gemini-3\.5-flash-lite/);
});

test("Gemini authentication failures skip remaining Gemini models but retain Groq fallback", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Return a successful result.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "invalid key" } }), {
          status: 403, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "groq");
  assert.deepEqual(calls.map((url) => url.includes("api.groq.com") ? "groq" : "gemini"), ["gemini", "groq"]);
});

test("Gemini model-specific HTTP 400 rotates to the next free Gemini model", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Return a successful result.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("gemini-3.8-flash")) {
        return new Response(JSON.stringify({ error: { message: "unsupported config" } }), {
          status: 400, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "gemini");
  assert.equal(response.model, "gemini-3.5-flash-lite");
  assert.equal(calls.length, 2);
});

test("all Gemini quota failures fall through to Groq without repeating a model", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Return a successful result.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "quota exhausted" } }), {
          status: 429, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "groq");
  assert.equal(response.attempts, 4);
  assert.equal(calls.length, 4);
  assert.match(calls[0], /gemini-3\.8-flash/);
  assert.match(calls[1], /gemini-3\.5-flash-lite/);
  assert.match(calls[2], /gemini-3\.1-flash-lite/);
  assert.match(calls[3], /api\.groq\.com/);
});

test("callAgentJson preserves bounded schema failure reasons across provider fallback", async () => {
  const calls = [];
  await assert.rejects(
    callAgentJson({
      role: "developer",
      systemPrompt: "Return JSON.",
      userPrompt: "Return a valid patch object.",
      env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
      fetchImpl: async (url) => {
        calls.push(url);
        const text = JSON.stringify({ unexpected: true });
        if (url.includes("generativelanguage.googleapis.com")) {
          return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text }] } }],
          }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response(JSON.stringify({
          choices: [{ message: { content: text } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
      validateResult: () => "patch must include numbered unified-diff hunk headers or verified no-change evidence",
      timeoutMs: 5000,
    }),
    /patch must include numbered unified-diff hunk headers or verified no-change evidence/,
  );
  assert.equal(calls.length, 4);
  assert.equal(calls.filter((url) => url.includes("generativelanguage.googleapis.com")).length, 3);
  assert.equal(calls.filter((url) => url.includes("api.groq.com")).length, 1);
  assert.ok(calls.every((url) => !url.includes(GEMINI_KEY) && !url.includes(GROQ_KEY)));
});

test("callAgentJson does not silently accept malformed or non-object model output", async () => {
  const response = async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: "[]" }] } }],
  }), { status: 200, headers: { "content-type": "application/json" } });
  await assert.rejects(() => callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Implement safely.",
    env: { GEMINI_API_KEY: GEMINI_KEY },
    fetchImpl: response,
    timeoutMs: 5000,
  }), /All configured Agent model providers failed/);
});

test("peer consultation records require task identity and distinct model providers", () => {
  const record = createPeerConsultationRecord({
    taskId: "issue-451",
    runId: "48770000000",
    consultations: [
      {
        provider: "groq",
        model: "openai/gpt-oss-120b",
        result: { root_causes: ["Patch format was invalid"], recommended_actions: ["Regenerate a complete diff"], risks: [] },
      },
      {
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        result: { root_causes: ["The generated hunk was malformed"], recommended_actions: ["Validate diff syntax before apply"], risks: ["Repeated patch retries"] },
      },
    ],
  });
  assert.equal(record.schema_version, 1);
  assert.equal(record.consultations.length, 2);
  assert.throws(() => createPeerConsultationRecord({
    taskId: "issue-451",
    runId: "48770000000",
    consultations: [
      { provider: "groq", model: "openai/gpt-oss-120b", result: { root_causes: [], recommended_actions: [], risks: [] } },
      { provider: "groq", model: "openai/gpt-oss-120b", result: { root_causes: [], recommended_actions: [], risks: [] } },
    ],
  }), /distinct providers/);
});

test("self-evolution accepts only measured improvements to prompt/profile files", () => {
  const proposal = validateSelfEvolutionProposal({
    schema_version: 1,
    summary: "Improve the Recovery Agent source-context prompt.",
    changed_files: [
      ".github/agents/prompts/recovery.md",
      ".github/agents/agent-intelligence-profiles.json",
    ],
    baseline_score: 72,
    candidate_score: 78,
    evidence: {
      tests_passed: true,
      security_passed: true,
      independent_review_passed: true,
    },
  });
  assert.equal(proposal.candidate_score, 78);
  assert.deepEqual(proposal.changed_files, [
    ".github/agents/agent-intelligence-profiles.json",
    ".github/agents/prompts/recovery.md",
  ]);
});

test("self-evolution rejects workflow, security-policy, and unrelated source changes", () => {
  for (const file of [
    ".github/workflows/ai-agent-team.yml",
    ".github/agents/agent-workflow-policy.test.mjs",
    ".github/agents/agent-security-scan.mjs",
    "src/routes/index.tsx",
  ]) {
    assert.throws(() => validateSelfEvolutionProposal({
      schema_version: 1,
      summary: "Attempted unsafe self-change.",
      changed_files: [file],
      baseline_score: 70,
      candidate_score: 80,
      evidence: { tests_passed: true, security_passed: true, independent_review_passed: true },
    }), /protected file paths/);
  }
});

test("self-evolution requires measurable gain and all independent gates", () => {
  const base = {
    schema_version: 1,
    summary: "Improve an Agent prompt.",
    changed_files: [".github/agents/prompts/qa.md"],
    baseline_score: 70,
    candidate_score: 71,
    evidence: { tests_passed: true, security_passed: true, independent_review_passed: true },
  };
  assert.throws(() => validateSelfEvolutionProposal(base), /at least two points/);
  assert.throws(() => validateSelfEvolutionProposal({
    ...base,
    candidate_score: 80,
    evidence: { tests_passed: true, security_passed: false, independent_review_passed: true },
  }), /passing tests, Security and independent review/);
});


test("self-evolution rejects path traversal and Windows path separators", () => {
  for (const file of [
    ".github/agents/prompts/../../workflows/unsafe.yml",
    ".github/agents/prompts/..\\agent-workflow-policy.test.mjs",
    ".github/agents/prompts/./recovery.md",
    ".github/agents/prompts/agent-malware.mjs",
  ]) {
    assert.throws(() => validateSelfEvolutionProposal({
      schema_version: 1,
      summary: "Attempted path traversal.",
      changed_files: [file],
      baseline_score: 70,
      candidate_score: 80,
      evidence: { tests_passed: true, security_passed: true, independent_review_passed: true },
    }), /protected file paths/);
  }
});


test("all legacy Agent request payloads are routed through the role profile", async () => {
  let requestedUrl = "";
  const payload = await callAgentPayload({
    role: "developer",
    url: "https://generativelanguage.googleapis.com/v1beta/models/legacy-model:generateContent",
    body: {
      systemInstruction: { parts: [{ text: "You are DEV." }] },
      contents: [{ role: "user", parts: [{ text: "Return a JSON patch summary." }] }],
      generationConfig: { maxOutputTokens: 2048 },
    },
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.headers["x-goog-api-key"], GEMINI_KEY);
      const request = JSON.parse(options.body);
      assert.equal(request.systemInstruction.parts[0].text, "You are DEV.");
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ patch: "diff --git a/src/a b/src/a", summary: "fixed" }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(requestedUrl.includes("gemini-3.8-flash"), true);
  assert.equal(payload.__provider, "gemini");
  assert.equal(JSON.parse(payload.candidates[0].content.parts[0].text).summary, "fixed");
  assert.equal(JSON.parse(payload.choices[0].message.content).summary, "fixed");
});

test("legacy Groq fallback requests are pinned to Groq and cannot silently switch providers", async () => {
  let callCount = 0;
  await assert.rejects(() => callAgentPayload({
    role: "developer",
    url: "https://api.groq.com/openai/v1/chat/completions",
    body: {
      messages: [
        { role: "system", content: "You are DEV." },
        { role: "user", content: "Return JSON." },
      ],
      max_completion_tokens: 1024,
    },
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      callCount += 1;
      assert.equal(url.includes("api.groq.com"), true);
      return new Response(JSON.stringify({ error: "unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    },
    timeoutMs: 5000,
  }), /All configured Agent model providers failed/);
  assert.equal(callCount, 1);
});

test("preferred provider reorders a role route without weakening its fallback chain", async () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  const preferred = await callAgentJson({
    role: "developer",
    preferredProvider: "groq",
    systemPrompt: "Return JSON.",
    userPrompt: "Return {ok:true}.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      assert.equal(url.includes("api.groq.com"), true);
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(routes[0].provider, "gemini");
  assert.equal(preferred.provider, "groq");
  assert.equal(preferred.result.ok, true);
});


test("preferred Gemini routing retains its full model fallback chain", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    preferredProvider: "gemini",
    systemPrompt: "Return JSON.",
    userPrompt: "Return a successful result.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("gemini-3.8-flash")) {
        return new Response(JSON.stringify({ error: { message: "quota exhausted" } }), {
          status: 429, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "gemini");
  assert.equal(response.model, "gemini-3.5-flash-lite");
  assert.equal(calls.length, 2);
  assert.match(calls[1], /gemini-3\.5-flash-lite/);
});

test("schema-invalid primary model output falls back to the next independent provider", async () => {
  const providers = [];
  const response = await callAgentJson({
    role: "recovery",
    preferredProvider: "groq",
    systemPrompt: "Return a complete patch object.",
    userPrompt: "Return a patch with a valid unified diff.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    validateResult: (result) => typeof result.patch === "string" && result.patch.startsWith("diff --git "),
    fetchImpl: async (url) => {
      if (url.includes("api.groq.com")) {
        providers.push("groq");
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ patch: "", summary: "empty" }) } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      providers.push("gemini");
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ patch: "diff --git a/src/a b/src/a", summary: "valid" }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.deepEqual(providers, ["groq", "gemini"]);
  assert.equal(response.provider, "gemini");
  assert.equal(response.fallback_used, true);
  assert.equal(response.result.summary, "valid");
});

test("Cloudflare is the final provider after Gemini model rotation and Groq fallback", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return one JSON object.",
    userPrompt: "Return a successful result.",
    env: {
      GEMINI_API_KEY: GEMINI_KEY,
      GROQ_API_KEY: GROQ_KEY,
      CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
      CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) });
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: { message: "quota exhausted" } }), {
          status: 429, headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({ error: { message: "rate limited" } }), {
          status: 429, headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "cloudflare");
  assert.equal(response.model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(response.attempts, 5);
  assert.equal(response.fallback_used, true);
  assert.deepEqual(calls.map(({ url }) =>
    url.includes("generativelanguage.googleapis.com") ? "gemini" :
      url.includes("api.groq.com") ? "groq" : "cloudflare"),
  ["gemini", "gemini", "gemini", "groq", "cloudflare"]);
  const cloudflare = calls.at(-1);
  assert.equal(cloudflare.url, "https://api.cloudflare.com/client/v4/accounts/" + CLOUDFLARE_ACCOUNT + "/ai/v1/chat/completions");
  assert.equal(cloudflare.body.model, "@cf/zai-org/glm-4.7-flash");
  assert.deepEqual(cloudflare.body.response_format, { type: "json_object" });
  assert.deepEqual(cloudflare.body.options, { rejectIfBusy: true });
});

test("Cloudflare uses Bearer authentication and normalizes OpenAI-compatible JSON", async () => {
  let request;
  const response = await callAgentJson({
    role: "release",
    systemPrompt: "Return JSON.",
    userPrompt: "Return {ok:true}.",
    env: {
      CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
      CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
    },
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ ok: true }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(request.options.headers.Authorization, "Bearer " + CLOUDFLARE_AI_KEY);
  assert.equal(request.body.messages[0].role, "system");
  assert.equal(request.body.messages[1].role, "user");
  assert.deepEqual(response.result, { ok: true });
  assert.equal(response.provider, "cloudflare");
});

test("Cloudflare failures are classified and daily quota or capacity errors are never retried", async () => {
  const cases = [
    { status: 403, code: 5035, category: "authentication_or_permission" },
    { status: 429, code: 3036, category: "daily_quota_exhausted" },
    { status: 429, code: 3040, category: "capacity_unavailable" },
    { status: 503, code: 5000, category: "provider_unavailable" },
  ];
  for (const item of cases) {
    let calls = 0;
    let failure;
    try {
      await callAgentJson({
        role: "developer",
        systemPrompt: "Return JSON.",
        userPrompt: "Return a result.",
        env: {
          CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
          CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
        },
        fetchImpl: async () => {
          calls++;
          return new Response(JSON.stringify({
            errors: [{ code: item.code, message: "mock Cloudflare error" }],
          }), { status: item.status, headers: { "content-type": "application/json" } });
        },
        timeoutMs: 5000,
      });
    } catch (error) {
      failure = error;
    }
    assert.equal(calls, 1);
    assert.equal(failure?.failures?.[0]?.category, item.category);
    assert.equal(failure?.failures?.[0]?.provider_code, String(item.code));
  }
});

test("Cloudflare malformed JSON and transport timeouts are classified without credential leakage", async () => {
  const env = {
    CLOUDFLARE_AI_API_TOKEN: CLOUDFLARE_AI_KEY,
    CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT,
  };
  let malformed;
  try {
    await callAgentJson({
      role: "developer", systemPrompt: "s", userPrompt: "u", env,
      fetchImpl: async () => new Response(JSON.stringify({
        choices: [{ message: { content: "{not-json" } }],
      }), { status: 200, headers: { "content-type": "application/json" } }),
      timeoutMs: 5000,
    });
  } catch (error) {
    malformed = error;
  }
  assert.equal(malformed?.failures?.[0]?.category, "malformed_response");

  let timeout;
  try {
    await callAgentJson({
      role: "developer", systemPrompt: "s", userPrompt: "u", env,
      fetchImpl: async () => { throw new Error("Agent model request timed out."); },
      timeoutMs: 5000,
    });
  } catch (error) {
    timeout = error;
  }
  assert.equal(timeout?.failures?.[0]?.category, "timeout");
  assert.equal(String(timeout?.message).includes(CLOUDFLARE_AI_KEY), false);
});

test("callAgentJson rejects non-function role validators before making a request", async () => {
  await assert.rejects(() => callAgentJson({
    role: "developer",
    systemPrompt: "Return JSON.",
    userPrompt: "Return an object.",
    env: { GEMINI_API_KEY: GEMINI_KEY },
    validateResult: true,
  }), /validateResult must be a function/);
});


test("team structure selects specialist peers while preserving mandatory safety gates", () => {
  assert.deepEqual(AGENT_TEAM_STRUCTURE.collaboration.dev_failure, [
    "peer_consultation",
    "peer_consultation_secondary",
  ]);
  assert.deepEqual(AGENT_TEAM_STRUCTURE.collaboration.qa_failure, ["debugger"]);
  assert.equal(AGENT_TEAM_STRUCTURE.limits.max_peer_agents, 2);
  assert.equal(AGENT_TEAM_STRUCTURE.limits.max_recovery_attempts, 1);
  assert.equal(AGENT_TEAM_STRUCTURE.guards.security_gate_required, true);
  assert.equal(AGENT_TEAM_STRUCTURE.guards.auto_merge_enabled, false);
});

test("team structure rejects duplicate providers, unsafe escalation and weakened security", () => {
  const base = {
    schema_version: 1,
    collaboration: {
      dev_failure: ["peer_consultation", "peer_consultation_secondary"],
      qa_failure: ["debugger"],
    },
    limits: { max_peer_agents: 2, max_recovery_attempts: 1 },
    guards: { security_gate_required: true, auto_merge_enabled: false },
  };
  assert.throws(() => validateAgentTeamStructure({
    ...base,
    collaboration: { ...base.collaboration, dev_failure: ["architect", "debugger"] },
  }), /distinct specialist providers/);
  assert.throws(() => validateAgentTeamStructure({
    ...base,
    limits: { ...base.limits, max_recovery_attempts: 3 },
  }), /execution contract/);
  assert.throws(() => validateAgentTeamStructure({
    ...base,
    guards: { ...base.guards, security_gate_required: false },
  }), /Security Gate/);
  assert.throws(() => validateAgentTeamStructure({
    ...base,
    guards: { ...base.guards, auto_merge_enabled: true },
  }), /auto-merge boundary/);
});

test("self-evolution may adjust the collaboration graph but not its immutable guardrails", () => {
  const proposal = validateSelfEvolutionProposal({
    schema_version: 1,
    summary: "Use a single peer specialist for low-risk DEV failures.",
    changed_files: [".github/agents/agent-team-structure.json"],
    baseline_score: 70,
    candidate_score: 74,
    evidence: { tests_passed: true, security_passed: true, independent_review_passed: true },
  });
  assert.deepEqual(proposal.changed_files, [".github/agents/agent-team-structure.json"]);
});
