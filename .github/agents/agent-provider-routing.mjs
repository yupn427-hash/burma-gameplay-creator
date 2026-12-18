import { resolveAgentProvider } from "./model-provider.mjs";

export const AGENT_PROVIDER_ROLES = Object.freeze([
  "chief",
  "developer",
  "independent_reviewer",
  "research",
  "product_design",
  "database",
  "devops",
  "performance",
  "app_audit",
]);

const ROLE_ALIASES = Object.freeze({
  goal_planner: "chief",
  debugger: "developer",
  qa: "independent_reviewer",
  security_review: "independent_reviewer",
  product_ux: "product_design",
});

function canonicalAgentRole(role) {
  const canonicalRole = ROLE_ALIASES[role] || role;
  if (!AGENT_PROVIDER_ROLES.includes(canonicalRole)) {
    throw new Error("Unknown Agent provider route: " + String(role));
  }
  return canonicalRole;
}

function configuredProviderForRole(role, env) {
  const key = "AGENT_PROVIDER_" + role.toUpperCase();
  const value = String(env[key] ?? "").trim().toLowerCase();
  if (value && value !== "inherit") return value;
  return String(env.AGENT_PROVIDER || "gemini").trim().toLowerCase();
}

export function resolveAgentProviderForRole(role, env = process.env) {
  const canonicalRole = canonicalAgentRole(role);
  return resolveAgentProvider({
    ...env,
    AGENT_PROVIDER: configuredProviderForRole(canonicalRole, env),
  });
}

export function resolveAgentFallbackForRole(role, env = process.env) {
  const canonicalRole = canonicalAgentRole(role);
  const primary = configuredProviderForRole(canonicalRole, env);
  const configured = String(env.AGENT_PROVIDER_FALLBACKS || "groq,cloudflare")
    .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  for (const provider of configured) {
    if (provider === primary) continue;
    try {
      return resolveAgentProvider({ ...env, AGENT_PROVIDER: provider });
    } catch {
      // Optional providers without valid credentials are skipped without logging secrets.
    }
  }
  return null;
}

export function createProviderUsageTracker() {
  const providers = new Map();
  function record(agent, provider, response, usage = {}) {
    let p = providers.get(provider);
    if (!p) {
      p = {
        provider,
        requests: 0,
        succeeded: 0,
        failed: 0,
        prompt_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        estimated_records: 0,
        agents: {},
      };
      providers.set(provider, p);
    }
    p.requests++;
    if (response?.ok) p.succeeded++;
    else p.failed++;
    p.prompt_tokens += Number(usage.prompt_tokens) || 0;
    p.output_tokens += Number(usage.output_tokens) || 0;
    p.total_tokens += Number(usage.total_tokens) || 0;
    if (usage.estimated === true) p.estimated_records++;
    const a = p.agents[agent] || {
      requests: 0,
      succeeded: 0,
      failed: 0,
      prompt_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      estimated_records: 0,
    };
    a.requests++;
    if (response?.ok) a.succeeded++;
    else a.failed++;
    a.prompt_tokens += Number(usage.prompt_tokens) || 0;
    a.output_tokens += Number(usage.output_tokens) || 0;
    a.total_tokens += Number(usage.total_tokens) || 0;
    if (usage.estimated === true) a.estimated_records++;
    p.agents[agent] = a;
  }
  return Object.freeze({
    record,
    summary: () => [...providers.values()].sort((a, b) => a.provider.localeCompare(b.provider)),
  });
}
