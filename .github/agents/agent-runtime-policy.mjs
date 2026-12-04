export const GROQ_AGENT_RUN_OUTPUT_LIMIT = 18000;
export const GROQ_FREE_TIER_TOKENS_PER_MINUTE = 8000;
export const GROQ_REQUEST_SAFETY_MARGIN_BYTES = 128;

export const GROQ_AGENT_OUTPUT_LIMITS = Object.freeze({
  "Research Agent": 1800,
  "Goal Planner": 3500,
  "Chief Agent": 1800,
  "Product and UX Agent": 1000,
  "QA Agent": 1000,
  "Developer Agent": 3000,
  "Debugger Agent": 2200,
  "Security Review Agent": 700,
});

export function resolveAgentOutputLimit(role, requestedMaxTokens, provider) {
  if (!Number.isInteger(requestedMaxTokens) || requestedMaxTokens < 1) {
    throw new Error("Requested agent output limit must be a positive integer.");
  }
  if (provider !== "groq") return requestedMaxTokens;
  const roleName = Object.keys(GROQ_AGENT_OUTPUT_LIMITS).find((name) => String(role).includes(name));
  return Math.min(requestedMaxTokens, GROQ_AGENT_OUTPUT_LIMITS[roleName] ?? 1000);
}

function byteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

function truncateUtf8(value, maxBytes) {
  let result = "";
  let used = 0;
  for (const character of value) {
    const size = byteLength(character);
    if (used + size > maxBytes) break;
    result += character;
    used += size;
  }
  return result;
}

/**
 * Preserve the task and agent instructions, trimming only optional repository
 * context to leave a safety margin below Groq Free's documented TPM ceiling.
 */
export function fitGroqRequestContext({
  systemPrompt,
  inputText,
  maxOutputTokens,
  contextMarker = "\n\nPROJECT CONTEXT:\n",
}) {
  if (typeof systemPrompt !== "string" || typeof inputText !== "string") {
    throw new Error("Groq prompt and input must be strings.");
  }
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 1) {
    throw new Error("Groq output-token reservation must be a positive integer.");
  }
  const maxInputBytes = GROQ_FREE_TIER_TOKENS_PER_MINUTE
    - maxOutputTokens - GROQ_REQUEST_SAFETY_MARGIN_BYTES;
  if (maxInputBytes < 1) {
    throw new Error("Groq output reservation leaves no safe input-token budget.");
  }
  const currentBytes = byteLength(systemPrompt + "\n" + inputText);
  if (currentBytes <= maxInputBytes) {
    return { inputText, originalInputBytes: currentBytes, finalInputBytes: currentBytes, contextTrimmed: false };
  }

  const markerIndex = inputText.lastIndexOf(contextMarker);
  if (markerIndex < 0) {
    throw new Error("Groq required prompt content exceeds the safe per-minute request budget; shorten the task or reduce supplied context.");
  }
  const fixedInput = inputText.slice(0, markerIndex + contextMarker.length);
  const optionalContext = inputText.slice(markerIndex + contextMarker.length);
  const fixedBytes = byteLength(systemPrompt + "\n" + fixedInput);
  const contextBudget = maxInputBytes - fixedBytes;
  if (contextBudget < 0) {
    throw new Error("Groq required prompt content exceeds the safe per-minute request budget; shorten the task or reduce supplied context.");
  }
  const truncationMarker = "\n[context partial]";
  const markerBytes = byteLength(truncationMarker);
  const canMarkTruncation = contextBudget >= markerBytes;
  const fittedContext = truncateUtf8(optionalContext, Math.max(0, contextBudget - (canMarkTruncation ? markerBytes : 0)));
  const contextTrimmed = fittedContext.length < optionalContext.length;
  const fittedInput = fixedInput + fittedContext + (contextTrimmed && canMarkTruncation ? truncationMarker : "");
  const finalInputBytes = byteLength(systemPrompt + "\n" + fittedInput);
  return {
    inputText: fittedInput,
    originalInputBytes: currentBytes,
    finalInputBytes,
    contextTrimmed,
  };
}
