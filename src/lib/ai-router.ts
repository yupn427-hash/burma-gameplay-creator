export type AiRouteKind = "fast" | "reasoning" | "creative";
export type AiProvider = "gemini" | "openai" | "cloudflare" | "openrouter";
export type AiProviderCandidate = { provider: AiProvider; model: string; apiKeySlot?: "primary" };
export type AiRouterEnv = {
  AI_MODEL?: string | undefined; AI_MODEL_FAST?: string | undefined; AI_MODEL_REASONING?: string | undefined; AI_MODEL_CREATIVE?: string | undefined;
  AI_PROVIDER?: string | undefined; AI_PROVIDER_FAST?: string | undefined; AI_PROVIDER_REASONING?: string | undefined; AI_PROVIDER_CREATIVE?: string | undefined;
  AI_FALLBACK_PROVIDERS?: string | undefined;
  GEMINI_API_KEY?: string | undefined; GEMINI_API_KEY_BACKUP?: string | undefined; OPENAI_API_KEY?: string | undefined; OPENROUTER_API_KEY?: string | undefined;
  AI?: unknown;
  GEMINI_MODEL?: string | undefined; GEMINI_MODEL_FAST?: string | undefined; GEMINI_MODEL_REASONING?: string | undefined; GEMINI_MODEL_CREATIVE?: string | undefined;
  OPENAI_MODEL?: string | undefined; OPENAI_MODEL_FAST?: string | undefined; OPENAI_MODEL_REASONING?: string | undefined; OPENAI_MODEL_CREATIVE?: string | undefined;
  OPENROUTER_MODEL?: string | undefined; OPENROUTER_MODEL_FAST?: string | undefined; OPENROUTER_MODEL_REASONING?: string | undefined; OPENROUTER_MODEL_CREATIVE?: string | undefined;
};
export type AiModelRoute = { kind: AiRouteKind; candidates: AiProviderCandidate[] };
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const CLOUDFLARE_FREE_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
] as const;
export const DEFAULT_OPENROUTER_MODEL = "google/gemma-4-26b-a4b-it:free";
const PROVIDERS: AiProvider[] = ["gemini", "openai", "cloudflare", "openrouter"];
function isProvider(value: string | undefined): value is AiProvider {
  return value === "gemini" || value === "openai" || value === "cloudflare" || value === "openrouter";
}
function providerKey(provider: AiProvider, env: AiRouterEnv): string | undefined {
  if (provider === "gemini") return env.GEMINI_API_KEY;
  if (provider === "openai") return env.OPENAI_API_KEY;
  if (provider === "openrouter") return env.OPENROUTER_API_KEY;
  return env.AI ? "cloudflare-workers-ai-binding" : undefined;
}
function providerModels(provider: AiProvider, kind: AiRouteKind, env: AiRouterEnv): string[] {
  if (provider === "cloudflare") return [...CLOUDFLARE_FREE_MODELS];
  if (provider === "gemini") {
    const configured = kind === "fast" ? env.GEMINI_MODEL_FAST || env.AI_MODEL_FAST :
      kind === "reasoning" ? env.GEMINI_MODEL_REASONING || env.AI_MODEL_REASONING :
      env.GEMINI_MODEL_CREATIVE || env.AI_MODEL_CREATIVE;
    return [configured?.trim() || env.GEMINI_MODEL?.trim() || env.AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL];
  }
  if (provider === "openrouter") {
    const configured = kind === "fast" ? env.OPENROUTER_MODEL_FAST :
      kind === "reasoning" ? env.OPENROUTER_MODEL_REASONING : env.OPENROUTER_MODEL_CREATIVE;
    const selected = configured?.trim() || env.OPENROUTER_MODEL?.trim();
    return [!selected || selected === "openrouter/free" ? DEFAULT_OPENROUTER_MODEL : selected];
  }
  if (provider === "openai") {
    const configured = kind === "fast" ? env.OPENAI_MODEL_FAST :
      kind === "reasoning" ? env.OPENAI_MODEL_REASONING : env.OPENAI_MODEL_CREATIVE;
    return [configured?.trim() || env.OPENAI_MODEL?.trim() || ""].filter(Boolean);
  }
  return [];
}
export function resolveAiModelRoute(task: string, input: string, env: AiRouterEnv): AiModelRoute {
  const normalizedTask = task.toLowerCase();
  let kind: AiRouteKind = "fast";
  if (/hero-encyclopedia|analytics|analysis|strategy|troubleshoot|coach|compare|research/.test(normalizedTask) || input.length > 6000) kind = "reasoning";
  else if (/caption|script|idea|creative|content|story|hook|title|description/.test(normalizedTask)) kind = "creative";

  const configuredModel = kind === "fast"
    ? env.GEMINI_MODEL_FAST || env.AI_MODEL_FAST
    : kind === "reasoning"
      ? env.GEMINI_MODEL_REASONING || env.AI_MODEL_REASONING
      : env.GEMINI_MODEL_CREATIVE || env.AI_MODEL_CREATIVE;
  const model = configuredModel?.trim() || env.GEMINI_MODEL?.trim() || env.AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const candidates: AiProviderCandidate[] = [];

  if (env.GEMINI_API_KEY?.trim()) {
    candidates.push({ provider: "gemini", model, apiKeySlot: "primary" });
  }
  if (candidates.length === 0) {
    candidates.push({ provider: "gemini", model, apiKeySlot: "primary" });
  }

  return { kind, candidates };
}
