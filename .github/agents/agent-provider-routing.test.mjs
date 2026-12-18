import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_PROVIDER_ROLES,
  createProviderUsageTracker,
  resolveAgentFallbackForRole,
  resolveAgentProviderForRole,
} from "./agent-provider-routing.mjs";

test("exposes only core Agent and on-demand specialist provider routes", () => {
  assert.deepEqual(AGENT_PROVIDER_ROLES, [
    "chief", "developer", "independent_reviewer",
    "research", "product_design", "database", "devops", "performance", "app_audit",
  ]);
});

test("core Agent routes default to Gemini when no provider override is configured", () => {
  const env = { GEMINI_API_KEY: "gemini-test" };
  for (const role of ["chief", "developer", "independent_reviewer"]) {
    assert.equal(resolveAgentProviderForRole(role, env).provider, "gemini");
  }
});

test("core Agent routes accept an explicit Groq provider when its key is configured", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_CHIEF: "groq",
    GROQ_API_KEY: "groq-test",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.equal(resolveAgentProviderForRole("chief", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("developer", env).provider, "gemini");
});

test("core Agent routes accept Cloudflare Workers AI when its credentials are configured", () => {
  const env = {
    AGENT_PROVIDER: "cloudflare",
    CLOUDFLARE_AI_API_TOKEN: "cloudflare-test",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  };
  assert.equal(resolveAgentProviderForRole("chief", env).provider, "cloudflare");
  assert.equal(resolveAgentProviderForRole("independent_reviewer", env).provider, "cloudflare");
});

test("alias-specific provider settings take precedence over canonical role settings", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_INDEPENDENT_REVIEWER: "cloudflare",
    AGENT_PROVIDER_QA: "groq",
    GROQ_API_KEY: "groq-test",
    CLOUDFLARE_AI_API_TOKEN: "cloudflare-test",
    CLOUDFLARE_ACCOUNT_ID: "b".repeat(32),
  };
  assert.equal(resolveAgentProviderForRole("qa", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("independent_reviewer", env).provider, "cloudflare");
});

test("legacy aliases resolve to their owning core Agent and preserve alias overrides", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DEBUGGER: "groq",
    GROQ_API_KEY: "groq-test",
    GEMINI_API_KEY: "gemini-test",
  };
  assert.equal(resolveAgentProviderForRole("goal_planner", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("debugger", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("developer", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("qa", { ...env, AGENT_PROVIDER_QA: "gemini" }).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("security_review", { ...env, AGENT_PROVIDER_SECURITY_REVIEW: "groq" }).provider, "groq");
  assert.equal(resolveAgentProviderForRole("product_ux", env).provider, "gemini");
});

test("on-demand specialists can use a configured supported provider", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DATABASE: "groq",
    GROQ_API_KEY: "groq-test",
  };
  assert.equal(resolveAgentProviderForRole("database", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("research", { ...env, AGENT_PROVIDER_RESEARCH: "gemini", GEMINI_API_KEY: "gemini-test" }).provider, "gemini");
});

test("App Audit remains isolated to Gemini and fails closed for non-Gemini overrides", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    GEMINI_API_KEY: "gemini-test",
    GROQ_API_KEY: "groq-test",
    CLOUDFLARE_AI_API_TOKEN: "cloudflare-test",
    CLOUDFLARE_ACCOUNT_ID: "c".repeat(32),
  };
  assert.equal(resolveAgentProviderForRole("app_audit", env).provider, "gemini");
  assert.throws(() => resolveAgentProviderForRole("app_audit", {
    ...env, AGENT_PROVIDER_APP_AUDIT: "groq",
  }), /App Audit requires Gemini/);
  assert.throws(() => resolveAgentProviderForRole("app_audit", {
    ...env, AGENT_PROVIDER_APP_AUDIT: "cloudflare",
  }), /App Audit requires Gemini/);
});

test("unknown Agent route fails closed", () => {
  assert.throws(() => resolveAgentProviderForRole("release", {}), /Unknown Agent provider route/);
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

test("Gemini role routing exposes Groq only as an optional executable fallback", () => {
  assert.equal(resolveAgentFallbackForRole("chief", {
    AGENT_PROVIDER: "gemini", GROQ_API_KEY: "groq-test",
  }).provider, "groq");
  assert.equal(resolveAgentFallbackForRole("qa", {
    AGENT_PROVIDER: "groq", GROQ_API_KEY: "groq-test",
  }), null);
  assert.equal(resolveAgentFallbackForRole("qa", {}), null);
});
