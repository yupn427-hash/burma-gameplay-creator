import fs from "node:fs";

const MODEL_CATALOG = Object.freeze({
  gemini: Object.freeze({ provider: "gemini", model: "gemini-3.8-flash", secret: "GEMINI_API_KEY" }),
  groq: Object.freeze({ provider: "groq", model: "openai/gpt-oss-120b", secret: "GROQ_API_KEY" }),
  groq_qwen: Object.freeze({ provider: "groq", model: "qwen/qwen3.8-27b", secret: "GROQ_API_KEY" }),
});

const PROFILE_PATH = new URL("./agent-intelligence-profiles.json", import.meta.url);
const PROFILE = JSON.parse(fs.readFileSync(PROFILE_PATH, "utf8"));
const STRUCTURE_PATH = new URL("./agent-team-structure.json", import.meta.url);
const STRUCTURE = JSON.parse(fs.readFileSync(STRUCTURE_PATH, "utf8"));

function validateProfiles(value) {
  const expectedRoles = [
    "pm", "architect", "developer", "recovery", "debugger", "release",
    "evolution", "qa", "security", "peer_consultation", "peer_consultation_secondary",
  ];
  const routeIds = new Set(Object.keys(MODEL_CATALOG));
  if (!value || value.schema_version !== 1 ||
      !value.role_provider_order || typeof value.role_provider_order !== "object" ||
      Array.isArray(value.role_provider_order)) {
    throw new Error("Agent intelligence profile configuration has an invalid schema.");
  }
  const actualRoles = Object.keys(value.role_provider_order).sort();
  if (JSON.stringify(actualRoles) !== JSON.stringify([...expectedRoles].sort())) {
    throw new Error("Agent intelligence profiles must define every supported role exactly once.");
  }
  for (const role of expectedRoles) {
    const route = value.role_provider_order[role];
    if (!Array.isArray(route) || route.length < 1 || route.length > routeIds.size ||
        route.some((provider) => !routeIds.has(provider)) ||
        new Set(route).size !== route.length) {
      throw new Error("Agent intelligence profile has an invalid provider order for role: " + role);
    }
  }
  const primaryProvider = (role) => MODEL_CATALOG[value.role_provider_order[role][0]].provider;
  if (primaryProvider("qa") !== "groq" ||
      primaryProvider("security") !== "groq" ||
      primaryProvider("peer_consultation") !== "groq" ||
      primaryProvider("peer_consultation_secondary") !== "gemini") {
    throw new Error("Independent QA, Security and peer-review model diversity cannot be weakened by profile changes.");
  }
  return value;
}

const VALIDATED_PROFILE = validateProfiles(PROFILE);
const ROLE_PROVIDER_ORDER = VALIDATED_PROFILE.role_provider_order;

export function validateAgentTeamStructure(value) {
  const allowedPeerRoles = new Set([
    "peer_consultation",
    "peer_consultation_secondary",
    "architect",
    "debugger",
    "release",
  ]);
  if (!isRecord(value) || value.schema_version !== 1 ||
      !isRecord(value.collaboration) || !isRecord(value.limits) || !isRecord(value.guards)) {
    throw new Error("Agent Team structure has an invalid schema.");
  }
  const devRoles = value.collaboration.dev_failure;
  const qaRoles = value.collaboration.qa_failure;
  if (!Array.isArray(devRoles) || devRoles.length < 1 || devRoles.length > 2 ||
      devRoles.some((role) => typeof role !== "string" || !allowedPeerRoles.has(role)) ||
      new Set(devRoles).size !== devRoles.length ||
      new Set(devRoles.map((role) => MODEL_CATALOG[ROLE_PROVIDER_ORDER[role][0]].provider)).size !== devRoles.length) {
    throw new Error("DEV failure collaboration must use one or two distinct specialist providers.");
  }
  if (!Array.isArray(qaRoles) || qaRoles.length !== 1 || qaRoles[0] !== "debugger") {
    throw new Error("QA failure collaboration must retain the Debugger Agent.");
  }
  if (!Number.isSafeInteger(value.limits.max_peer_agents) ||
      value.limits.max_peer_agents !== devRoles.length ||
      value.limits.max_peer_agents < 1 || value.limits.max_peer_agents > 2 ||
      value.limits.max_recovery_attempts !== 1) {
    throw new Error("Agent Team collaboration limits exceed the validated execution contract.");
  }
  if (value.guards.security_gate_required !== true || value.guards.auto_merge_enabled !== false) {
    throw new Error("The mandatory Security Gate and disabled auto-merge boundary cannot be changed.");
  }
  return Object.freeze({
    schema_version: 1,
    collaboration: Object.freeze({
      dev_failure: Object.freeze([...devRoles]),
      qa_failure: Object.freeze(["debugger"]),
    }),
    limits: Object.freeze({
      max_peer_agents: value.limits.max_peer_agents,
      max_recovery_attempts: 1,
    }),
    guards: Object.freeze({
      security_gate_required: true,
      auto_merge_enabled: false,
    }),
  });
}

export const AGENT_TEAM_STRUCTURE = validateAgentTeamStructure(STRUCTURE);

const EVOLUTION_POLICY = Object.freeze({
  allowed_profile_path: ".github/agents/agent-intelligence-profiles.json",
  allowed_structure_path: ".github/agents/agent-team-structure.json",
  prompt_path_pattern: /^\.github\/agents\/prompts\/[a-z0-9][a-z0-9._-]*\.md$/i,
  protected_paths: Object.freeze([
    ".github/workflows/",
    ".github/agents/agent-intelligence-kernel.mjs",
    ".github/agents/agent-workflow-policy.test.mjs",
    ".github/agents/agent-security-scan.mjs",
    ".github/agents/model-provider.mjs",
    ".github/agents/agent-provider-routing.mjs",
  ]),
  minimum_score_gain: 2,
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getProviderCredential(provider, env) {
  const definition = MODEL_CATALOG[provider];
  const apiKey = env[definition.secret];
  if (typeof apiKey !== "string" || !apiKey.trim()) return null;
  return { provider: definition.provider, route_id: provider, model: definition.model, apiKey };
}

export function resolveAgentModelRoute(role, env = process.env) {
  if (typeof role !== "string" || !Object.hasOwn(ROLE_PROVIDER_ORDER, role)) {
    throw new Error("Unknown Agent intelligence role: " + String(role));
  }
  const routes = ROLE_PROVIDER_ORDER[role]
    .map((provider) => getProviderCredential(provider, env))
    .filter(Boolean);
  if (routes.length === 0) {
    throw new Error("No free-tier model credentials are configured for Agent role: " + role);
  }
  return Object.freeze(routes.map((route) => Object.freeze(route)));
}

export function describeAgentModelRoute(routes) {
  if (!Array.isArray(routes) || routes.length < 1 ||
      routes.some((route) => !isRecord(route) || typeof route.provider !== "string" ||
        typeof route.model !== "string")) {
    throw new Error("Agent model route is invalid.");
  }
  return routes.map(({ provider, model }) => ({ provider, model }));
}

export function buildRelevantSourceContext({ file, content, taskText, budget }) {
  if (typeof file !== "string" || !file.trim() ||
      typeof content !== "string" || typeof taskText !== "string" ||
      !Number.isSafeInteger(budget) || budget < 1000 || budget > 50000) {
    throw new Error("Relevant source context input is invalid.");
  }
  const lines = content.split(/\r?\n/);
  const heading = "===== RELEVANT WINDOWS FROM COMPLETE FILE: " + file + " (" + lines.length + " lines) =====\n";
  if (heading.length + content.length <= budget) {
    return "===== COMPLETE FILE: " + file + " (" + lines.length + " lines) =====\n" + content;
  }

  const stopWords = new Set([
    "this", "that", "with", "from", "only", "file", "into", "then", "when",
    "what", "where", "which", "must", "should", "have", "will", "your",
    "task", "change", "update", "make", "exact", "visible", "label",
  ]);
  const terms = [...new Set((taskText + " " + file).toLowerCase().match(/[a-z][a-z0-9_$-]{3,}/g) || [])]
    .filter((term) => !stopWords.has(term));
  const scored = lines.map((line, index) => ({
    index,
    score: terms.reduce((total, term) => total + (line.toLowerCase().includes(term) ? 1 : 0), 0),
  }));
  const centers = [];
  const segmentCount = Math.min(4, Math.max(1, Math.ceil(lines.length / 60)));
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const start = Math.floor((segment * lines.length) / segmentCount);
    const end = Math.max(start + 1, Math.floor(((segment + 1) * lines.length) / segmentCount));
    const best = scored.slice(start, end).filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score || left.index - right.index)[0];
    if (best && centers.every((center) => Math.abs(center - best.index) > 5)) centers.push(best.index);
  }
  if (!centers.length) {
    centers.push(Math.floor(lines.length / 3));
    if (lines.length > 12) centers.push(Math.floor((lines.length * 2) / 3));
  }
  const topScored = scored.filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index);
  for (const item of topScored) {
    if (centers.length >= 4) break;
    if (centers.every((center) => Math.abs(center - item.index) > 5)) centers.push(item.index);
  }

  const lineCap = Math.max(100, Math.min(300, Math.floor(budget / 25)));
  const headerCount = Math.min(8, lines.length);
  const renderLines = (start, end, center) => {
    const selected = [];
    for (let index = start; index <= end; index += 1) {
      const isCenter = index === center;
      const cap = isCenter ? Math.min(1400, Math.floor(budget / 3)) : lineCap;
      const original = lines[index];
      const value = original.length > cap ? original.slice(0, cap) + " … [line truncated]" : original;
      selected.push((index + 1) + ": " + value);
    }
    return "LINES " + (start + 1) + "-" + (end + 1) + " OF " + lines.length + "\n" + selected.join("\n");
  };

  const blocks = [];
  const header = renderLines(0, headerCount - 1, -1);
  blocks.push(header);
  let used = heading.length + header.length;
  for (const center of centers) {
    let accepted = false;
    for (const radius of [2, 1, 0]) {
      const start = Math.max(0, center - radius);
      const end = Math.min(lines.length - 1, center + radius);
      const block = renderLines(start, end, center);
      const separatorLength = 7;
      if (used + separatorLength + block.length <= budget) {
        blocks.push(block);
        used += separatorLength + block.length;
        accepted = true;
        break;
      }
    }
    if (!accepted) continue;
  }

  if (blocks.length === 1 && lines.length > headerCount) {
    const center = centers[0] ?? Math.floor(lines.length / 2);
    const line = renderLines(center, center, center);
    if (used + 7 + line.length <= budget) blocks.push(line);
  }
  const result = heading + blocks.join("\n...\n");
  if (result.length > budget) throw new Error("Relevant source context exceeded its hard character budget.");
  return result;
}

function parseRetryAfterMs(headers) {
  const retryAfter = headers?.get?.("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(60_000, Math.max(1_000, seconds * 1000));
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.min(60_000, Math.max(1_000, date - Date.now()));
  }
  for (const header of ["x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"]) {
    const value = headers?.get?.(header);
    const match = typeof value === "string" ? value.match(/^(\d+(?:\.\d+)?)(ms|s|m)$/i) : null;
    if (!match) continue;
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multiplier = unit === "ms" ? 1 : unit === "m" ? 60_000 : 1000;
    return Math.min(60_000, Math.max(1_000, amount * multiplier));
  }
  return 15_000;
}

function extractProviderText(provider, payload) {
  if (provider === "gemini") {
    const parts = payload?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return "";
    return parts
      .filter((part) => part && part.thought !== true && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text).join("\n");
  }
  return "";
}

function parseJsonObject(raw, provider) {
  const normalized = String(raw || "").trim()
    .replace(/^\uFEFF/, "")
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "")
    .trim();
  if (!normalized) throw new Error(provider + " returned an empty final response.");

  try {
    const direct = JSON.parse(normalized);
    if (!isRecord(direct)) throw new Error(provider + " returned a non-object JSON response.");
    return direct;
  } catch (error) {
    if (error?.message?.includes("non-object JSON response")) throw error;
  }

  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (start < 0) {
      if (character === "{") {
        start = index;
        depth = 1;
        inString = false;
        escaped = false;
      }
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          const candidate = JSON.parse(normalized.slice(start, index + 1));
          if (isRecord(candidate)) return candidate;
        } catch {
          // Continue scanning for the next complete JSON object.
        }
        start = -1;
      }
    }
  }
  throw new Error(provider + " returned malformed JSON object (response_chars=" + normalized.length + ").");
}

async function requestProvider(route, { systemPrompt, userPrompt, maxOutputTokens, timeoutMs, fetchImpl, role }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("Agent model request timed out.")), timeoutMs);
  try {
    let url;
    let headers;
    let body;
    if (route.provider === "gemini") {
      url = "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(route.model) + ":generateContent";
      headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": route.apiKey,
      };
      body = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
          thinkingConfig: {
            thinkingLevel: "MEDIUM",
          },
          ...(Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0
            ? { maxOutputTokens } : {}),
        },
      };
    } else {
      url = "https://api.groq.com/openai/v1/chat/completions";
      headers = {
        "Content-Type": "application/json",
        Authorization: "Bearer " + route.apiKey,
      };
      body = {
        model: route.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.1,
        response_format: { type: "json_object" },
        reasoning_effort: "low",
        include_reasoning: false,
        max_completion_tokens: maxOutputTokens || 4096,
      };
    }

    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      if (!response.ok) {
        const httpError = new Error(route.provider + " request failed with HTTP " + response.status + ".");
        httpError.status = response.status;
        if (response.status === 429) httpError.retryAfterMs = parseRetryAfterMs(response.headers);
        throw httpError;
      }
      throw new Error(route.provider + " returned a non-JSON HTTP response (" + response.status + ").");
    }
    if (!response.ok) {
      const httpError = new Error(route.provider + " request failed with HTTP " + response.status + ".");
      httpError.status = response.status;
      if (response.status === 429) httpError.retryAfterMs = parseRetryAfterMs(response.headers);
      throw httpError;
    }
    const text = extractProviderText(route.provider, payload);
    if (!text.trim()) {
      const finishReason = route.provider === "gemini"
        ? payload?.candidates?.[0]?.finishReason
        : payload?.choices?.[0]?.finish_reason;
      throw new Error(route.provider + " returned no final content (finish_reason=" + String(finishReason || "unknown") + ").");
    }
    return parseJsonObject(text, route.provider);
  } finally {
    clearTimeout(timeout);
  }
}

export async function callAgentJson({
  role,
  systemPrompt,
  userPrompt,
  env = process.env,
  fetchImpl = fetch,
  maxOutputTokens = 4096,
  timeoutMs = 90_000,
  preferredProvider,
  onlyProvider = false,
  validateResult,
} = {}) {
  if (typeof systemPrompt !== "string" || !systemPrompt.trim() ||
      typeof userPrompt !== "string" || !userPrompt.trim()) {
    throw new Error("Agent systemPrompt and userPrompt are required.");
  }
  if (typeof fetchImpl !== "function") throw new Error("Agent fetch implementation is required.");
  if (validateResult !== undefined && typeof validateResult !== "function") {
    throw new Error("Agent validateResult must be a function when provided.");
  }
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 32768) {
    throw new Error("Agent maxOutputTokens must be between 128 and 32768.");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    throw new Error("Agent timeoutMs must be between 1000 and 120000.");
  }

  let routes = resolveAgentModelRoute(role, env);
  if (preferredProvider !== undefined) {
    if (!["gemini", "groq"].includes(preferredProvider)) {
      throw new Error("Unknown preferred Agent model provider: " + String(preferredProvider));
    }
    const preferredIndex = routes.findIndex((route) => route.provider === preferredProvider);
    if (onlyProvider) {
      if (preferredIndex < 0) throw new Error("Requested Agent provider is not configured: " + preferredProvider);
      routes = [routes[preferredIndex]];
    } else if (preferredIndex >= 0) {
      routes = [routes[preferredIndex], ...routes.filter((route) => route.provider !== preferredProvider)];
    }
  }
  const failures = [];
  let totalAttempts = 0;
  for (const route of routes) {
    let rateLimitRetries = 0;
    while (true) {
      totalAttempts += 1;
      try {
        const result = await requestProvider(route, {
          systemPrompt,
          userPrompt,
          maxOutputTokens,
          timeoutMs,
          fetchImpl,
          role,
        });
        if (validateResult && validateResult(result) !== true) {
          throw new Error(route.provider + " response failed the Agent role schema.");
        }
        return Object.freeze({
          result,
          provider: route.provider,
          model: route.model,
          attempts: totalAttempts,
          fallback_used: failures.length > 0 || rateLimitRetries > 0,
        });
      } catch (error) {
        if (error?.status === 429 && rateLimitRetries === 0 &&
            Number.isSafeInteger(error.retryAfterMs) && error.retryAfterMs <= 30_000) {
          rateLimitRetries += 1;
          await new Promise((resolve) => setTimeout(resolve, error.retryAfterMs));
          continue;
        }
        failures.push({
          provider: route.provider,
          message: String(error?.message || "Unknown provider failure").slice(0, 240),
        });
        break;
      }
    }
  }
  throw new Error("All configured Agent model providers failed: " +
    failures.map((failure) => failure.provider + ": " + failure.message).join(" | "));
}

export async function callAgentPayload({
  role,
  url,
  body,
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 90_000,
  validateResult,
} = {}) {
  if (typeof url !== "string" || !url.trim() || !isRecord(body)) {
    throw new Error("Agent provider URL and request body are required.");
  }
  const systemPrompt = body.systemInstruction?.parts
    ?.map((part) => part?.text || "").join("\n") ||
    body.messages?.filter((message) => message?.role === "system")
      .map((message) => String(message.content || "")).join("\n");
  const userPrompt = body.contents
    ?.flatMap((content) => content?.parts || [])
    .map((part) => part?.text || "").join("\n") ||
    body.messages?.filter((message) => message?.role === "user")
      .map((message) => String(message.content || "")).join("\n");
  if (!systemPrompt?.trim() || !userPrompt?.trim()) {
    throw new Error("Agent provider payload is missing its system or user prompt.");
  }
  const isGroqRequest = url.includes("api.groq.com/openai/v1/chat/completions");
  const response = await callAgentJson({
    role,
    systemPrompt,
    userPrompt,
    env,
    fetchImpl,
    timeoutMs,
    maxOutputTokens: ["developer", "recovery", "debugger"].includes(role)
      ? Math.max(Number(body.generationConfig?.maxOutputTokens || body.max_completion_tokens || body.max_tokens || 4096), 8192)
      : Number(body.generationConfig?.maxOutputTokens || body.max_completion_tokens || body.max_tokens || 4096),
    ...(isGroqRequest ? { preferredProvider: "groq", onlyProvider: true } : {}),
    ...(validateResult ? { validateResult } : {}),
  });
  const serialized = JSON.stringify(response.result);
  return Object.freeze({
    candidates: [{
      finishReason: "STOP",
      content: { parts: [{ text: serialized }] },
    }],
    choices: [{ message: { content: serialized } }],
    __provider: response.provider,
    __model: response.model,
    __fallback_used: response.fallback_used,
  });
}

export function createPeerConsultationRecord({
  taskId,
  runId,
  consultations,
  createdAt = new Date().toISOString(),
} = {}) {
  if (typeof taskId !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,127}$/.test(taskId)) {
    throw new Error("Peer consultation taskId is invalid.");
  }
  if (!/^\d+$/.test(String(runId ?? "")) || Number(runId) < 1) {
    throw new Error("Peer consultation runId must be a positive workflow run ID.");
  }
  if (!Array.isArray(consultations) || consultations.length < 1 || consultations.length > 2) {
    throw new Error("Peer consultation must contain one or two independent responses.");
  }
  const normalized = consultations.map((item) => {
    if (!isRecord(item) || !["gemini", "groq"].includes(item.provider) ||
        item.model !== MODEL_CATALOG[item.provider]?.model || !isRecord(item.result) ||
        !Array.isArray(item.result.root_causes) ||
        !Array.isArray(item.result.recommended_actions) ||
        !Array.isArray(item.result.risks)) {
      throw new Error("Peer consultation response failed its structured contract.");
    }
    for (const key of ["root_causes", "recommended_actions", "risks"]) {
      if (item.result[key].length > 8 ||
          item.result[key].some((value) => typeof value !== "string" || !value.trim() || value.length > 500)) {
        throw new Error("Peer consultation " + key + " must contain at most eight non-empty strings.");
      }
    }
    return {
      provider: item.provider,
      model: item.model,
      result: {
        root_causes: item.result.root_causes,
        recommended_actions: item.result.recommended_actions,
        risks: item.result.risks,
      },
    };
  });
  if (new Set(normalized.map((item) => item.provider)).size !== normalized.length) {
    throw new Error("Peer consultations must come from distinct providers.");
  }
  if (!Number.isFinite(Date.parse(createdAt))) throw new Error("Peer consultation createdAt is invalid.");
  return Object.freeze({
    schema_version: 1,
    task_id: taskId,
    run_id: String(runId),
    created_at: createdAt,
    consultations: normalized,
  });
}

export function validateSelfEvolutionProposal(proposal) {
  if (!isRecord(proposal) || proposal.schema_version !== 1 ||
      typeof proposal.summary !== "string" || !proposal.summary.trim() ||
      !Array.isArray(proposal.changed_files) || proposal.changed_files.length < 1 ||
      proposal.changed_files.length > 5 ||
      proposal.changed_files.some((file) => typeof file !== "string" ||
        file.includes("\\") || file.startsWith("/") ||
        file.split("/").some((segment) => segment === ".." || segment === "." || segment === "") ||
        !(file === EVOLUTION_POLICY.allowed_profile_path || file === EVOLUTION_POLICY.allowed_structure_path || EVOLUTION_POLICY.prompt_path_pattern.test(file)) ||
        EVOLUTION_POLICY.protected_paths.some((blocked) =>
          blocked.endsWith("/") ? file.startsWith(blocked) : file === blocked)) ||
      new Set(proposal.changed_files).size !== proposal.changed_files.length) {
    throw new Error("Self-evolution proposal contains invalid or protected file paths.");
  }
  const { baseline_score: baseline, candidate_score: candidate } = proposal;
  if (!Number.isFinite(baseline) || !Number.isFinite(candidate) ||
      baseline < 0 || baseline > 100 || candidate < 0 || candidate > 100 ||
      candidate < baseline + EVOLUTION_POLICY.minimum_score_gain) {
    throw new Error("Self-evolution must improve the measured benchmark score by at least two points.");
  }
  if (!isRecord(proposal.evidence) ||
      proposal.evidence.tests_passed !== true ||
      proposal.evidence.security_passed !== true ||
      proposal.evidence.independent_review_passed !== true) {
    throw new Error("Self-evolution requires passing tests, Security and independent review evidence.");
  }
  return Object.freeze({
    schema_version: 1,
    summary: proposal.summary.trim(),
    changed_files: [...proposal.changed_files].sort(),
    baseline_score: baseline,
    candidate_score: candidate,
    evidence: {
      tests_passed: true,
      security_passed: true,
      independent_review_passed: true,
    },
  });
}
