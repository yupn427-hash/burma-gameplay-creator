import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_PROVIDER_ROLES, createProviderUsageTracker, resolveAgentProviderForRole } from "./agent-provider-routing.mjs";

test("exposes only core Agent and on-demand specialist provider routes", () => {
  assert.deepEqual(AGENT_PROVIDER_ROLES, [
    "chief", "developer", "independent_reviewer",
    "research", "product_design", "database", "devops", "performance",
  ]);
});

test("core Agent routes support per-role overrides and inherited defaults", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_CHIEF: "groq",
    AGENT_PROVIDER_INDEPENDENT_REVIEWER: "cloudflare",
    GROQ_API_KEY: "groq-test",
    CLOUDFLARE_API_TOKEN: "test-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    GEMINI_API_KEY: "gemini-test",
  };
  assert.equal(resolveAgentProviderForRole("chief", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("independent_reviewer", env).provider, "cloudflare");
  assert.equal(resolveAgentProviderForRole("developer", env).provider, "gemini");
});

test("debugger provider override remains effective after role consolidation", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DEBUGGER: "groq",
    GEMINI_API_KEY: "gemini-test",
    GROQ_API_KEY: "groq-test",
  };
  assert.equal(resolveAgentProviderForRole("debugger", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("developer", env).provider, "gemini");
});

test("legacy internal role names resolve to their owning core Agent", () => {
  const env = { AGENT_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test" };
  assert.equal(resolveAgentProviderForRole("goal_planner", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("debugger", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("qa", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("security_review", env).provider, "gemini");
  assert.equal(resolveAgentProviderForRole("product_ux", env).provider, "gemini");
});

test("on-demand specialists can use dedicated providers", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_DATABASE: "groq",
    GROQ_API_KEY: "groq-test",
  };
  assert.equal(resolveAgentProviderForRole("database", env).provider, "groq");
});

test("usage is aggregated by core Agent and provider", () => {
  const tracker = createProviderUsageTracker();
  tracker.record("independent_reviewer", "groq", { ok: true }, { prompt_tokens: 10, output_tokens: 5, total_tokens: 15 });
  tracker.record("independent_reviewer", "groq", { ok: false }, { prompt_tokens: 20, total_tokens: 20, estimated: true });
  tracker.record("developer", "gemini", { ok: true }, { prompt_tokens: 7, output_tokens: 3, total_tokens: 10 });
  const summary = tracker.summary();
  const groq = summary.find((item) => item.provider === "groq");
  assert.equal(summary.length, 2);
  assert.equal(groq.requests, 2);
  assert.equal(groq.succeeded, 1);
  assert.equal(groq.failed, 1);
  assert.equal(groq.total_tokens, 35);
  assert.equal(groq.estimated_records, 1);
  assert.equal(groq.agents.independent_reviewer.total_tokens, 35);
});

test("unknown Agent route fails closed", () => {
  assert.throws(() => resolveAgentProviderForRole("release", {}), /Unknown Agent provider route/);
});


test("legacy QA and Security provider overrides remain independent after role consolidation", () => {
  const env = {
    AGENT_PROVIDER: "gemini",
    AGENT_PROVIDER_QA: "groq",
    AGENT_PROVIDER_SECURITY_REVIEW: "cloudflare",
    GROQ_API_KEY: "groq-test",
    CLOUDFLARE_API_TOKEN: "test-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  };
  assert.equal(resolveAgentProviderForRole("qa", env).provider, "groq");
  assert.equal(resolveAgentProviderForRole("security_review", env).provider, "cloudflare");
});
