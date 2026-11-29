export type AiRouteKind = "fast" | "reasoning" | "creative";
export type AiProvider = "gemini" | "openai" | "anthropic" | "cloudflare" | "openrouter" | "azure-foundry";
export type AiProviderCandidate = { provider: AiProvider; model: string };

export type AiRouterEnv = {
  AI_MODEL?: string; AI_MODEL_FAST?: string; AI_MODEL_REASONING?: string; AI_MODEL_CREATIVE?: string;
  AI_PROVIDER?: string; AI_PROVIDER_FAST?: string; AI_PROVIDER_REASONING?: string; AI_PROVIDER_CREATIVE?: string;
  AI_FALLBACK_PROVIDERS?: string;
  GEMINI_API_KEY?: string; OPENAI_API_KEY?: string; ANTHROPIC_API_KEY?: string; OPENROUTER_API_KEY?: string; AZURE_FOUNDRY_API_KEY?: string; AZURE_FOUNDRY_ENDPOINT?: string; AZURE_FOUNDRY_MODEL?: string; AZURE_FOUNDRY_MODEL_FAST?: string; AZURE_FOUNDRY_MODEL_REASONING?: string; AZURE_FOUNDRY_MODEL_CREATIVE?: string;
  AI?: unknown;
  GEMINI_MODEL?: string; GEMINI_MODEL_FAST?: string; GEMINI_MODEL_REASONING?: string; GEMINI_MODEL_CREATIVE?: string;
  OPENAI_MODEL?: string; OPENAI_MODEL_FAST?: string; OPENAI_MODEL_REASONING?: string; OPENAI_MODEL_CREATIVE?: string;
  ANTHROPIC_MODEL?: string; ANTHROPIC_MODEL_FAST?: string; ANTHROPIC_MODEL_REASONING?: string; ANTHROPIC_MODEL_CREATIVE?: string;
  OPENROUTER_MODEL?: string; OPENROUTER_MODEL_FAST?: string; OPENROUTER_MODEL_REASONING?: string; OPENROUTER_MODEL_CREATIVE?: string;
};

export type AiModelRoute = { kind: AiRouteKind; candidates: AiProviderCandidate[] };
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_CLOUDFLARE_MODEL = "@cf/zai-org/glm-4.7-flash";
const PROVIDERS: AiProvider[] = ["gemini", "openai", "anthropic", "cloudflare", "openrouter", "azure-foundry"];
function isProvider(value: string | undefined): value is AiProvider {
  return value === "gemini" || value === "openai" || value === "anthropic" || value === "cloudflare" || value === "openrouter" || value === "azure-foundry";
}
function providerKey(provider: AiProvider, env: AiRouterEnv): string | undefined {
  if (provider === "gemini") return env.GEMINI_API_KEY;
  if (provider === "openai") return env.OPENAI_API_KEY;
  if (provider === "anthropic") return env.ANTHROPIC_API_KEY;
  if (provider === "openrouter") return env.OPENROUTER_API_KEY;
  if (provider === "azure-foundry") return env.AZURE_FOUNDRY_API_KEY;
  return env.AI ? "cloudflare-workers-ai-binding" : undefined;
}
function providerModel(provider: AiProvider, kind: AiRouteKind, env: AiRouterEnv): string | undefined {
  if (provider === "gemini") {
    const configured = kind === "fast" ? env.GEMINI_MODEL_FAST || env.AI_MODEL_FAST :
      kind === "reasoning" ? env.GEMINI_MODEL_REASONING || env.AI_MODEL_REASONING :
      env.GEMINI_MODEL_CREATIVE || env.AI_MODEL_CREATIVE;
    return configured?.trim() || env.GEMINI_MODEL?.trim() || env.AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  }
  if (provider === "cloudflare") return DEFAULT_CLOUDFLARE_MODEL;
  if (provider === "azure-foundry") {
    const configured = kind === "fast" ? env.AZURE_FOUNDRY_MODEL_FAST :
      kind === "reasoning" ? env.AZURE_FOUNDRY_MODEL_REASONING : env.AZURE_FOUNDRY_MODEL_CREATIVE;
    return configured?.trim() || env.AZURE_FOUNDRY_MODEL?.trim();
  }
  if (provider === "openrouter") {
    const configured = kind === "fast" ? env.OPENROUTER_MODEL_FAST :
      kind === "reasoning" ? env.OPENROUTER_MODEL_REASONING : env.OPENROUTER_MODEL_CREATIVE;
    return configured?.trim() || env.OPENROUTER_MODEL?.trim() || "openrouter/free";
  }
  if (provider === "openai") {
    const configured = kind === "fast" ? env.OPENAI_MODEL_FAST :
      kind === "reasoning" ? env.OPENAI_MODEL_REASONING : env.OPENAI_MODEL_CREATIVE;
    return configured?.trim() || env.OPENAI_MODEL?.trim();
  }
  const configured = kind === "fast" ? env.ANTHROPIC_MODEL_FAST :
    kind === "reasoning" ? env.ANTHROPIC_MODEL_REASONING : env.ANTHROPIC_MODEL_CREATIVE;
  return configured?.trim() || env.ANTHROPIC_MODEL?.trim();
}

/** Selects a task class and an ordered, credential-aware provider fallback chain. */
export function resolveAiModelRoute(task: string, input: string, env: AiRouterEnv): AiModelRoute {
  const normalizedTask = task.toLowerCase();
  let kind: AiRouteKind = "fast";
  if (/hero-encyclopedia|analytics|analysis|strategy|troubleshoot|coach|compare|research/.test(normalizedTask) || input.length > 6000) {
    kind = "reasoning";
  } else if (/caption|script|idea|creative|content|story|hook|title|description/.test(normalizedTask)) {
    kind = "creative";
  }
  const configuredPreference = kind === "fast" ? env.AI_PROVIDER_FAST || env.AI_PROVIDER :
    kind === "reasoning" ? env.AI_PROVIDER_REASONING || env.AI_PROVIDER :
    env.AI_PROVIDER_CREATIVE || env.AI_PROVIDER;
  const randomMode = configuredPreference?.trim().toLowerCase() === "random";
  const preferred: AiProvider = isProvider(configuredPreference) ? configuredPreference : "gemini";
  const fallbackOrder = (env.AI_FALLBACK_PROVIDERS || "gemini,openai,anthropic,cloudflare,openrouter")
    .split(",").map((value) => value.trim().toLowerCase()).filter(isProvider);
  let order: AiProvider[];
  if (randomMode) {
    // Shuffle all supported providers; unavailable credentials/models are filtered below.
    order = [...PROVIDERS];
    for (let index = order.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
    }
  } else {
    order = [preferred, ...fallbackOrder, ...PROVIDERS]
      .filter((provider, index, all) => all.indexOf(provider) === index);
  }
  const candidates = order.flatMap((provider) => {
    const model = providerModel(provider, kind, env);
    if (!model || !providerKey(provider, env)?.trim()) return [];
    return [{ provider, model }];
  });
  if (!candidates.length) {
    return { kind, candidates: [{ provider: preferred, model: providerModel(preferred, kind, env) || "unconfigured-model" }] };
  }
  return { kind, candidates };
}
