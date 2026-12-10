import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_PROVIDER_ROLES, createProviderUsageTracker, resolveAgentProviderForRole } from "./agent-provider-routing.mjs";

test("exposes only core Agent and on-demand specialist provider routes", () => {
  assert.deepEqual(AGENT_PROVIDER_ROLES, [
    "chief", "developer", "independent_reviewer",
    "research", "product_design", "database", "devops", "performance", "app_audit",
  ]);
});

test("core Agent routes enforce Gemini and reject non-Gemini defaults or overrides", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_CHIEF: "gemini",
    AGENT_PROVIDER_INDEPENDENT_REVIEWER: "inherit",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.equal(resolveAgentProviderForRole("chief", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("independent_reviewer", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("developer", env).provider, "gemini");
  assert.throws(() => resolveAgentProviderForRole("chief", { ...env, AGENT_PROVIDER: "groq" }), /Gemini-only/);
  assert.throws(() => resolveAgentProviderForRole("independent_reviewer", {
    ...env, AGENT_PROVIDER_INDEPENDENT_REVIEWER: "cloudflare",
  }), /Gemini-only/);
});

test("debugger alias cannot override the Gemini-only policy", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DEBUGGER: "groq",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.throws(() => resolveAgentProviderForRole("debugger", env), /Gemini-only/);
  assert.equal(resolveAgentProviderForRole("developer", {
    AGENT_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test",
  }).provider, "gemini");
});

test("legacy internal role names resolve to their owning core Agent", () => {
  const env = { AGENT_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test" };
  assert.equal(resolveAgentProviderForRole("goal_planner", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("debugger", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("qa", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("security_review", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("product_ux", env).provider, "gemini");
});

test("on-demand specialists cannot select a non-Gemini provider", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DATABASE: "groq",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.throws(() => resolveAgentProviderForRole("database", env), /Gemini-only/);
});

test("usage is aggregated by core Agent and provider", () => {
  const tracker = createProviderUsageTracker();
  tracker.record("independent_reviewer", "gemini", { ok: true }, { prompt_tokens: 10, output_tokens: 5, total_tokens: 15 });
  tracker.record("independent_reviewer", "gemini", { ok: false }, { prompt_tokens: 20, total_tokens: 20, estimated: true });
  tracker.record("developer", "gemini", { ok: true }, { prompt_tokens: 7, output_tokens: 3, total_tokens: 10 });
  const summary = tracker.summary();
  const gemini = summary.find((item) => item.provider === "gemini");
  assert.equal(summary.length, 1);
  assert.equal(gemini.requests, 3);
  assert.equal(gemini.succeeded, 2);
  assert.equal(gemini.failed, 1);
  assert.equal(gemini.total_tokens, 45);
  assert.equal(gemini.estimated_records, 1);
  assert.equal(gemini.agents.independent_reviewer.total_tokens, 35);
});

test("App Audit route is Gemini-only and fails closed for every non-Gemini override", () => {
  const env = { AGENT_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test" };
  assert.equal(resolveAgentProviderForRole("app_audit", env).provider, "gemini");
  assert.throws(() => resolveAgentProviderForRole("app_audit", {
    ...env, AGENT_PROVIDER_APP_AUDIT: "groq",
  }), /Gemini-only/);
  assert.throws(() => resolveAgentProviderForRole("app_audit", {
    ...env, AGENT_PROVIDER_APP_AUDIT: "cloudflare",
  }), /Gemini-only/);
});

test("unknown Agent route fails closed", () => {
  assert.throws(() => resolveAgentProviderForRole("release", {}), /Unknown Agent provider route/);
});


test("legacy QA and Security aliases fail closed on non-Gemini configuration", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_QA: "groq",
    AGENT_PROVIDER_SECURITY_REVIEW: "cloudflare",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.throws(() => resolveAgentProviderForRole("qa", env), /Gemini-only/);
  assert.throws(() => resolveAgentProviderForRole("security_review", env), /Gemini-only/);
});


test("Gemini role routing exposes Groq only as an optional fallback", async () => {
  const { resolveAgentFallbackForRole } = await import("./agent-provider-routing.mjs");
  assert.equal(resolveAgentFallbackForRole("chief", { GROQ_API_KEY: "groq-test" }).provider, "groq");
  assert.equal(resolveAgentFallbackForRole("qa", {}), null);
});
