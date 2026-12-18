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

// Alias-specific settings take precedence over the owning core Agent's route.
function configuredProviderForRole(role, env) {
  const canonicalRole = canonicalAgentRole(role);
  const keys = [...new Set([
    "AGENT_PROVIDER_" + String(role).toUpperCase(),
    "AGENT_PROVIDER_" + canonicalRole.toUpperCase(),
  ])];
  for (const key of keys) {
    const value = String(env[key] ?? "").trim().toLowerCase();
    if (value && value !== "inherit") return value;
  }
  return String(env.AGENT_PROVIDER || "gemini").trim().toLowerCase();
}

export function resolveAgentProviderForRole(role, env = process.env) {
  const canonicalRole = canonicalAgentRole(role);
  const route = resolveAgentProvider({
    ...env,
    AGENT_PROVIDER: configuredProviderForRole(role, env),
  });
  if (canonicalRole === "app_audit" && route.provider !== "gemini") {
    throw new Error("App Audit requires Gemini; provider fallback is disabled.");
  }
  return route;
}

export function resolveAgentFallbackForRole(role, env = process.env) {
  const canonicalRole = canonicalAgentRole(role);
  const primary = configuredProviderForRole(role, env);
  // fetchAgentModel currently implements only the Gemini -> Groq fallback
  // contract. Do not advertise a fallback route the runtime cannot execute.
  if (primary !== "gemini") return null;
  if (typeof env.GROQ_API_KEY !== "string" || !env.GROQ_API_KEY.trim()) return null;
  return resolveAgentProvider({ ...env, AGENT_PROVIDER: "groq" });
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
