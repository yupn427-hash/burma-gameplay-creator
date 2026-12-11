import test from "node:test";
import assert from "node:assert/strict";
import {
  callAgentJson,
  AGENT_TEAM_STRUCTURE,
  buildRelevantSourceContext,
  callAgentPayload,
  createPeerConsultationRecord,
  describeAgentModelRoute,
  resolveAgentModelRoute,
  validateAgentTeamStructure,
  validateSelfEvolutionProposal,
} from "./agent-intelligence-kernel.mjs";

const GEMINI_KEY = "gemini-secret-test";
const GROQ_KEY = "groq-secret-test";

test("coding roles prioritize Gemini 3.8 Flash and retain free provider fallbacks", () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  assert.deepEqual(describeAgentModelRoute(routes), [
    { provider: "gemini", model: "gemini-3.8-flash" },
    { provider: "groq", model: "qwen/qwen3.8-27b" },
    { provider: "groq", model: "openai/gpt-oss-120b" },
  ]);
});

test("QA and Security prioritize an independent Groq model", () => {
  for (const role of ["qa", "security"]) {
    const routes = resolveAgentModelRoute(role, {
      GEMINI_API_KEY: GEMINI_KEY,
      GROQ_API_KEY: GROQ_KEY,
    });
    assert.deepEqual(describeAgentModelRoute(routes), [
      { provider: "groq", model: "openai/gpt-oss-120b" },
      { provider: "gemini", model: "gemini-3.8-flash" },
      { provider: "groq", model: "qwen/qwen3.8-27b" },
    ]);
  }
  const peers = describeAgentModelRoute(resolveAgentModelRoute("peer_consultation", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  }));
  assert.deepEqual(peers, [
    { provider: "groq", model: "qwen/qwen3.8-27b" },
    { provider: "gemini", model: "gemini-3.8-flash" },
    { provider: "groq", model: "openai/gpt-oss-120b" },
  ]);
});

test("secondary peer consultation prioritizes Gemini for a second independent opinion", () => {
  const routes = resolveAgentModelRoute("peer_consultation_secondary", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  assert.equal(routes[0].provider, "gemini");
  assert.equal(routes[1].provider, "groq");
  assert.equal(routes[1].model, "openai/gpt-oss-120b");
  assert.equal(routes[2].model, "qwen/qwen3.8-27b");
});

test("Cloudflare is excluded from active routes until its API credential is verified", () => {
  assert.throws(() => resolveAgentModelRoute("release", {
    CLOUDFLARE_API_TOKEN: "unauthorized-token",
    CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  }), /No free-tier model credentials/);
});

test("unknown roles and missing provider credentials fail closed", () => {
  assert.throws(() => resolveAgentModelRoute("root", {}), /Unknown Agent intelligence role/);
  assert.throws(() => resolveAgentModelRoute("developer", {}), /No free-tier model credentials/);
});

test("route descriptions never expose provider credentials", () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  const description = JSON.stringify(describeAgentModelRoute(routes));
  assert.equal(description.includes(GEMINI_KEY), false);
  assert.equal(description.includes(GROQ_KEY), false);
});

test("callAgentJson falls back from Groq to Gemini and returns provider metadata", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("api.groq.com")) {
      const request = JSON.parse(options.body);
      assert.equal(request.include_reasoning, false);
      assert.equal(request.max_completion_tokens >= 4096, true);
      return new Response(JSON.stringify({ error: { message: "rate limited" } }), {
        status: 429,
        headers: { "content-type": "application/json", "x-ratelimit-reset-tokens": "1ms" },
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
  assert.equal(response.attempts, 3);
  assert.equal(response.fallback_used, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url.includes("api.groq.com"), true);
  assert.equal(calls[1].url.includes("api.groq.com"), true);
  assert.equal(calls[2].url.includes("gemini-3.8-flash"), true);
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
        model: "gemini-3.8-flash",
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
      assert.equal(request.generationConfig.thinkingConfig.thinkingLevel, "MEDIUM");
      assert.equal(request.generationConfig.maxOutputTokens >= 8192, true);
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


test("relevant source context stays within hard budgets and samples distant matches", () => {
  const lines = Array.from({ length: 240 }, (_, index) => {
    const marker = [14, 119, 229].includes(index) ? "Generate voice button label" : "unrelated component implementation";
    return "const line" + (index + 1) + " = " + JSON.stringify(marker + " " + "x".repeat(90)) + ";";
  });
  const result = buildRelevantSourceContext({
    file: "src/routes/voiceover.test.tsx",
    content: lines.join("\n"),
    taskText: "Change Generate voice button label",
    budget: 5000,
  });
  assert.ok(result.length <= 5000);
  assert.ok(result.includes("Generate voice"));
  const ranges = [...result.matchAll(/LINES (\d+)-(\d+) OF 240/g)].map((match) => Number(match[1]));
  assert.ok(ranges.some((start) => start > 100));
  assert.ok(ranges.some((start) => start > 200));
});

test("relevant source context preserves small complete files and rejects invalid budgets", () => {
  const complete = buildRelevantSourceContext({
    file: "src/example.ts",
    content: "export const value = 1;",
    taskText: "value",
    budget: 1000,
  });
  assert.match(complete, /COMPLETE FILE/);
  assert.match(complete, /export const value = 1/);
  assert.throws(() => buildRelevantSourceContext({
    file: "src/example.ts",
    content: "x",
    taskText: "x",
    budget: 999,
  }), /input is invalid/);
});


test("Gemini thought parts are excluded and JSON objects are extracted from fenced output", async () => {
  const response = await callAgentJson({
    role: "developer",
    systemPrompt: "Return a JSON object.",
    userPrompt: "Return approved true.",
    env: { GEMINI_API_KEY: GEMINI_KEY },
    fetchImpl: async () => new Response(JSON.stringify({
      candidates: [{
        finishReason: "STOP",
        content: { parts: [
          { thought: true, text: "Internal reasoning that is not the final answer." },
          { text: "Here is the result:\n```json\n{\"approved\":true}\n```" },
        ] },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.deepEqual(response.result, { approved: true });
});

test("Groq responses without final content fall through to the next independent provider", async () => {
  const calls = [];
  const response = await callAgentJson({
    role: "security",
    systemPrompt: "Return a JSON verdict.",
    userPrompt: "Review this patch.",
    env: { GEMINI_API_KEY: GEMINI_KEY, GROQ_API_KEY: GROQ_KEY },
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("api.groq.com")) {
        return new Response(JSON.stringify({
          choices: [{ finish_reason: "length", message: { content: null, reasoning: "Reasoning only." } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ is_safe: true }) }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.deepEqual(response.result, { is_safe: true });
  assert.equal(response.provider, "gemini");
  assert.equal(calls.length, 2);
});
