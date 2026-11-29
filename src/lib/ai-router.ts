export type AiRouteKind = "fast" | "reasoning" | "creative";

export type AiRouterEnv = {
  AI_MODEL?: string;
  AI_MODEL_FAST?: string;
  AI_MODEL_REASONING?: string;
  AI_MODEL_CREATIVE?: string;
};

export type AiModelRoute = {
  kind: AiRouteKind;
  model: string;
  fallbackModel?: string;
};

const DEFAULT_MODEL = "gemini-3.5-flash-lite";

/**
 * Deterministic first-stage routing. It deliberately uses only configured
 * Gemini model IDs until additional provider credentials/adapters are added.
 */
export function resolveAiModelRoute(
  task: string,
  input: string,
  env: AiRouterEnv,
): AiModelRoute {
  const baseModel = env.AI_MODEL || DEFAULT_MODEL;
  const normalizedTask = task.toLowerCase();
  let kind: AiRouteKind = "fast";

  if (
    /hero-encyclopedia|analytics|analysis|strategy|troubleshoot|coach|compare|research/.test(normalizedTask) ||
    input.length > 6000
  ) {
    kind = "reasoning";
  } else if (/caption|script|idea|creative|content|story|hook|title|description/.test(normalizedTask)) {
    kind = "creative";
  }

  const configuredModel =
    kind === "reasoning" ? env.AI_MODEL_REASONING :
    kind === "creative" ? env.AI_MODEL_CREATIVE :
    env.AI_MODEL_FAST;
  const model = configuredModel?.trim() || baseModel;

  return {
    kind,
    model,
    ...(model !== baseModel ? { fallbackModel: baseModel } : {}),
  };
}
