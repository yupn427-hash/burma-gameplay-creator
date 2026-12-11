import test from "node:test";
import assert from "node:assert/strict";
import {
  callAgentJson,
  callAgentPayload,
  createPeerConsultationRecord,
  describeAgentModelRoute,
  resolveAgentModelRoute,
  validateSelfEvolutionProposal,
} from "./agent-intelligence-kernel.mjs";

const GEMINI_KEY = "gemini-secret-test";
const GROQ_KEY = "groq-secret-test";
const CLOUDFLARE_KEY = "cloudflare-secret-test";
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";

test("coding roles prioritize Gemini 3.8 Flash and retain free provider fallbacks", () => {
  const routes = resolveAgentModelRoute("developer", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
    CLOUDFLARE_API_TOKEN: CLOUDFLARE_KEY,
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
  });
  assert.deepEqual(describeAgentModelRoute(routes), [
    { provider: "gemini", model: "gemini-3.8-flash" },
    { provider: "groq", model: "openai/gpt-oss-120b" },
    { provider: "cloudflare", model: "@cf/zai-org/glm-4.7-flash" },
  ]);
});

test("QA and Security prioritize an independent Groq model", () => {
  for (const role of ["qa", "security", "peer_consultation"]) {
    const routes = resolveAgentModelRoute(role, {
      GEMINI_API_KEY: GEMINI_KEY,
      GROQ_API_KEY: GROQ_KEY,
    });
    assert.deepEqual(describeAgentModelRoute(routes), [
      { provider: "groq", model: "openai/gpt-oss-120b" },
      { provider: "gemini", model: "gemini-3.8-flash" },
    ]);
  }
});

test("secondary peer consultation prioritizes Gemini for a second independent opinion", () => {
  const routes = resolveAgentModelRoute("peer_consultation_secondary", {
    GEMINI_API_KEY: GEMINI_KEY,
    GROQ_API_KEY: GROQ_KEY,
  });
  assert.equal(routes[0].provider, "gemini");
  assert.equal(routes[1].provider, "groq");
});

test("Cloudflare is included only when both its token and valid account ID exist", () => {
  assert.deepEqual(
    describeAgentModelRoute(resolveAgentModelRoute("release", {
      GEMINI_API_KEY: GEMINI_KEY,
      CLOUDFLARE_API_TOKEN: CLOUDFLARE_KEY,
    })),
    [{ provider: "gemini", model: "gemini-3.8-flash" }],
  );
  assert.throws(() => resolveAgentModelRoute("release", {
    CLOUDFLARE_API_TOKEN: CLOUDFLARE_KEY,
    CLOUDFLARE_ACCOUNT_ID: "invalid",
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


test("Cloudflare Workers AI is used only as an optional configured fallback", async () => {
  let requestedUrl = "";
  const response = await callAgentJson({
    role: "release",
    systemPrompt: "Return a JSON result.",
    userPrompt: "Summarize this patch.",
    env: {
      CLOUDFLARE_API_TOKEN: CLOUDFLARE_KEY,
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
    },
    fetchImpl: async (url) => {
      requestedUrl = url;
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ summary: "Reviewed" }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
    timeoutMs: 5000,
  });
  assert.equal(response.provider, "cloudflare");
  assert.equal(response.model, "@cf/zai-org/glm-4.7-flash");
  assert.equal(requestedUrl.includes("/accounts/" + ACCOUNT_ID + "/ai/v1/chat/completions"), true);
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
