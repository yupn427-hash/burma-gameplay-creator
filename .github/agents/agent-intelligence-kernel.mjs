import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const MODEL_CATALOG = Object.freeze({
  gemini: Object.freeze({ models: Object.freeze(["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]), secret: "GEMINI_API_KEY" }),
  groq: Object.freeze({ model: "openai/gpt-oss-120b", secret: "GROQ_API_KEY" }),
  cloudflare: Object.freeze({ model: "@cf/zai-org/glm-4.7-flash", secret: "CLOUDFLARE_AI_API_TOKEN", accountIdEnv: "CLOUDFLARE_ACCOUNT_ID" }),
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
  const providers = new Set(["gemini", "groq", "cloudflare"]);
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
    if (!Array.isArray(route) || route.length < 1 || route.length > providers.size ||
        route.some((provider) => !providers.has(provider)) ||
        new Set(route).size !== route.length ||
        (route.includes("cloudflare") && route.at(-1) !== "cloudflare")) {
      throw new Error("Agent intelligence profile has an invalid provider order for role: " + role);
    }
  }
  if (value.role_provider_order.qa[0] !== "groq" ||
      value.role_provider_order.security[0] !== "groq" ||
      value.role_provider_order.peer_consultation[0] !== "groq" ||
      value.role_provider_order.peer_consultation_secondary[0] !== "gemini") {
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
      new Set(devRoles.map((role) => ROLE_PROVIDER_ORDER[role][0])).size !== devRoles.length) {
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

function getProviderCredentials(provider, env) {
  const definition = MODEL_CATALOG[provider];
  const apiKey = env[definition.secret];
  if (typeof apiKey !== "string" || !apiKey.trim()) return [];
  if (provider === "cloudflare") {
    const accountId = env[definition.accountIdEnv];
    if (typeof accountId !== "string" || !/^[a-f0-9]{32}$/i.test(accountId)) return [];
    return [{ provider, model: definition.model, apiKey, accountId }];
  }
  const models = definition.models || [definition.model];
  return models.map((model) => ({ provider, model, apiKey }));
}

export function resolveAgentModelRoute(role, env = process.env) {
  if (typeof role !== "string" || !Object.hasOwn(ROLE_PROVIDER_ORDER, role)) {
    throw new Error("Unknown Agent intelligence role: " + String(role));
  }
  const routes = ROLE_PROVIDER_ORDER[role]
    .flatMap((provider) => getProviderCredentials(provider, env));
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


export function validateAgentSourceEdits(edits, allowedPaths, readSource) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length < 1 ||
      new Set(allowedPaths).size !== allowedPaths.length ||
      typeof readSource !== "function" ||
      !Array.isArray(edits) || edits.length < 1 || edits.length > 40) {
    throw new Error("Agent source edits require a non-empty PM allowlist and one to forty edits.");
  }
  const allowed = new Set(allowedPaths);
  const seen = new Set();
  const working = new Map();
  const normalized = [];
  let totalCharacters = 0;
  for (const edit of edits) {
    if (!isRecord(edit) || Object.keys(edit).some((key) => !["path", "find", "replace"].includes(key)) ||
        typeof edit.path !== "string" || !allowed.has(edit.path) ||
        edit.path.startsWith("/") || edit.path.includes("\\") ||
        edit.path.split("/").some((part) => part === "." || part === ".." || part === "") ||
        typeof edit.find !== "string" || edit.find.length < 8 || edit.find.length > 6000 ||
        typeof edit.replace !== "string" || edit.replace.length > 12000 ||
        edit.find === edit.replace) {
      throw new Error("Agent source edit has an invalid path, exact-match string, or replacement.");
    }
    const identity = edit.path + "\u0000" + edit.find;
    if (seen.has(identity)) throw new Error("Agent source edits contain a duplicate exact-match operation.");
    seen.add(identity);
    totalCharacters += edit.find.length + edit.replace.length;
    if (totalCharacters > 60000) throw new Error("Agent source edits exceed the bounded 60,000-character edit budget.");
    if (!working.has(edit.path)) {
      const source = readSource(edit.path);
      if (typeof source !== "string") throw new Error("Agent source reader did not return text for " + edit.path);
      working.set(edit.path, source);
    }
    const source = working.get(edit.path);
    const first = source.indexOf(edit.find);
    if (first < 0 || source.indexOf(edit.find, first + edit.find.length) >= 0) {
      throw new Error("Agent exact source match must occur exactly once in " + edit.path + ".");
    }
    working.set(edit.path, source.slice(0, first) + edit.replace + source.slice(first + edit.find.length));
    normalized.push(Object.freeze({ path: edit.path, find: edit.find, replace: edit.replace }));
  }
  return Object.freeze(normalized);
}

export function applyAgentSourceEdits(edits, allowedPaths, readSource) {
  const normalized = validateAgentSourceEdits(edits, allowedPaths, readSource);
  const changed = new Map();
  for (const edit of normalized) {
    const current = changed.has(edit.path) ? changed.get(edit.path) : readSource(edit.path);
    const first = current.indexOf(edit.find);
    if (first < 0 || current.indexOf(edit.find, first + edit.find.length) >= 0) {
      throw new Error("Agent exact source match changed or became ambiguous in " + edit.path + ".");
    }
    changed.set(edit.path, current.slice(0, first) + edit.replace + current.slice(first + edit.find.length));
  }
  return changed;
}

export function buildAgentUnifiedPatch(edits, allowedPaths, readSource) {
  const changed = applyAgentSourceEdits(edits, allowedPaths, readSource);
  const paths = [...changed.keys()].sort();
  const directory = fs.mkdtempSync(join(tmpdir(), "agent-source-patch-"));
  try {
    execFileSync("git", ["init", "--quiet", directory], { stdio: "ignore" });
    execFileSync("git", ["-C", directory, "config", "user.name", "Agent Patch Builder"]);
    execFileSync("git", ["-C", directory, "config", "user.email", "agent-patch-builder@localhost"]);
    for (const file of paths) {
      const original = readSource(file);
      const target = join(directory, file);
      fs.mkdirSync(dirname(target), { recursive: true });
      fs.writeFileSync(target, original, "utf8");
    }
    execFileSync("git", ["-C", directory, "add", "--", ...paths], { stdio: "ignore" });
    execFileSync("git", ["-C", directory, "commit", "--quiet", "-m", "Exact source baseline"], { stdio: "ignore" });
    for (const [file, content] of changed) {
      const target = join(directory, file);
      fs.mkdirSync(dirname(target), { recursive: true });
      fs.writeFileSync(target, content, "utf8");
    }
    const patch = execFileSync("git", [
      "-C", directory, "diff", "--no-ext-diff", "--no-renames", "--no-color", "--", ...paths,
    ], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    if (!patch.trim()) throw new Error("Agent source edits produced no effective source changes.");
    const headers = [...patch.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)];
    if (headers.length !== paths.length ||
        headers.some((match) => match[1] !== match[2] || !changed.has(match[1]))) {
      throw new Error("Deterministic Git patch paths do not match the exact structured edit paths.");
    }
    return Object.freeze({ patch, paths: Object.freeze(paths) });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

export function validateAgentNoChangeEvidence(result, allowedPaths, requiredEvidenceCount, readSource) {
  if (!isRecord(result) || result.no_change !== true || result.patch !== "" ||
      !Array.isArray(allowedPaths) || allowedPaths.length < 1 ||
      !Number.isSafeInteger(requiredEvidenceCount) || requiredEvidenceCount < 1 ||
      typeof readSource !== "function" || !Array.isArray(result.evidence) ||
      result.evidence.length < requiredEvidenceCount || result.evidence.length > 10) {
    throw new Error("Agent no-change result does not satisfy its evidence contract.");
  }
  const allowed = new Set(allowedPaths);
  const seen = new Set();
  const evidence = result.evidence.map((item) => {
    if (!isRecord(item) || typeof item.path !== "string" || !allowed.has(item.path) ||
        typeof item.quote !== "string" || item.quote.trim().length < 20 ||
        item.quote.length > 500) {
      throw new Error("Agent no-change evidence contains an invalid path or source quote.");
    }
    const identity = item.path + "::" + item.quote;
    if (seen.has(identity)) throw new Error("Agent no-change evidence contains a duplicate quote.");
    seen.add(identity);
    const source = readSource(item.path);
    if (typeof source !== "string" || !source.includes(item.quote)) {
      throw new Error("Agent no-change evidence quote does not exactly match its allowed source file: " + item.path);
    }
    return Object.freeze({ path: item.path, quote: item.quote });
  });
  return Object.freeze(evidence);
}

export function buildAgentSourceContext(file, content, taskText, budget) {
  if (typeof file !== "string" || !file.trim() ||
      typeof content !== "string" || typeof taskText !== "string" ||
      !Number.isSafeInteger(budget) || budget < 256 || budget > 100_000) {
    throw new Error("Agent source-context inputs are invalid.");
  }
  const sourceLines = content.split(/\r?\n/);
  const header = "===== BOUNDED SOURCE CONTEXT: " + file + " (" + sourceLines.length + " lines) =====\n";
  if (header.length >= budget) {
    throw new Error("Agent source-context budget is too small for its file header.");
  }
  if (content.length + header.length <= budget) return header + content;

  const stopWords = new Set([
    "this", "that", "with", "from", "only", "file", "into", "then", "when",
    "what", "where", "which", "must", "should", "have", "will", "your",
    "task", "change", "update", "make", "exact", "visible", "label",
  ]);
  const terms = [...new Set((taskText + " " + file).toLowerCase()
    .match(/[a-z][a-z0-9_$-]{3,}/g) || [])].filter((term) => !stopWords.has(term));
  const ranked = sourceLines.map((line, index) => ({
    index,
    score: terms.reduce((score, term) => score + (line.toLowerCase().includes(term) ? 1 : 0), 0),
  })).filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index);

  const selected = [];
  let used = header.length;
  const renderWindow = (start, end) => {
    const marker = "===== EXACT SOURCE LINES " + (start + 1) + "-" + (end + 1) + " (marker is not source code) =====\n";
    return marker + sourceLines.slice(start, end + 1).join("\n");
  };
  const overlaps = (start, end) => selected.some((window) =>
    start <= window.end + 1 && end >= window.start - 1
  );

  for (const hit of ranked) {
    if (selected.some((window) => hit.index >= window.start && hit.index <= window.end)) continue;
    let accepted = false;
    for (let radius = 6; radius >= 0; radius -= 1) {
      const start = Math.max(0, hit.index - radius);
      const end = Math.min(sourceLines.length - 1, hit.index + radius);
      if (overlaps(start, end)) continue;
      const rendered = renderWindow(start, end);
      const separatorLength = selected.length ? 2 : 0;
      if (used + separatorLength + rendered.length + 1 > budget) continue;
      selected.push({ start, end, rendered });
      used += separatorLength + rendered.length + 1;
      accepted = true;
      break;
    }
    if (!accepted && used >= budget - 120) break;
  }

  if (selected.length === 0) {
    const fallbackCandidates = [
      { start: 0, end: Math.min(7, sourceLines.length - 1) },
      { start: Math.max(0, sourceLines.length - 8), end: sourceLines.length - 1 },
    ];
    for (const candidate of fallbackCandidates) {
      if (overlaps(candidate.start, candidate.end)) continue;
      const rendered = renderWindow(candidate.start, candidate.end);
      const separatorLength = selected.length ? 2 : 0;
      if (used + separatorLength + rendered.length + 1 <= budget) {
        selected.push({ ...candidate, rendered });
        used += separatorLength + rendered.length + 1;
      }
    }
  }

  if (selected.length === 0) {
    throw new Error("Agent source-context budget cannot fit one complete exact source line; refusing to truncate code.");
  }
  selected.sort((left, right) => left.start - right.start);
  const result = header + selected.map((window) => window.rendered).join("\n\n") + "\n";
  if (result.length > budget) {
    throw new Error("Agent source-context builder exceeded its hard character budget.");
  }
  return result;
}
export function buildCompleteAgentSourceContext(file, content) {
  if (typeof file !== "string" || !file.trim() || typeof content !== "string") {
    throw new Error("Complete agent source-context inputs are invalid.");
  }
  const lineCount = content.split(/\r?\n/).length;
  return "===== COMPLETE SOURCE FILE: " + file + " (" + lineCount + " lines) =====\n" + content;
}

function extractProviderText(provider, payload) {
  if (provider === "gemini") {
    return payload?.candidates?.[0]?.content?.parts?.map((part) => part?.text || "").join("") || "";
  }
  return payload?.choices?.[0]?.message?.content || "";
}

function parseJsonObject(raw, provider) {
  const normalized = String(raw || "").trim()
    .replace(/^\uFEFF/, "")
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "")
    .trim();
  let parsed;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    throw new Error(provider + " returned malformed JSON.");
  }
  if (!isRecord(parsed)) throw new Error(provider + " returned a non-object JSON response.");
  return parsed;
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
            thinkingLevel: ["developer", "recovery", "debugger", "security"].includes(role) ? "MEDIUM" : "LOW",
          },
          ...(Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0
            ? { maxOutputTokens } : {}),
        },
      };
    } else if (route.provider === "cloudflare") {
      url = "https://api.cloudflare.com/client/v4/accounts/" + route.accountId + "/ai/v1/chat/completions";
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
        ...(Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0 ? { max_completion_tokens: maxOutputTokens } : {}),
        options: { rejectIfBusy: true },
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
        ...(Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0
          ? { max_completion_tokens: ["developer", "recovery", "debugger"].includes(role)
            ? Math.max(maxOutputTokens, 4096)
            : maxOutputTokens }
          : {}),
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
      const error = new Error(route.provider + " returned a non-JSON HTTP response (" + response.status + ").");
      error.status = response.status;
      throw error;
    }
    if (!response.ok) {
      const providerError = route.provider === "cloudflare"
        ? payload?.errors?.[0]
        : payload?.error;
      const providerCode = providerError?.code ?? providerError?.status ?? providerError?.type ?? null;
      const error = new Error(route.provider + " request failed with HTTP " + response.status + ".");
      error.status = response.status;
      if (providerCode !== null) error.providerCode = String(providerCode);
      throw error;
    }
    const text = extractProviderText(route.provider, payload);
    if (!text.trim()) throw new Error(route.provider + " returned an empty response.");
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
  maxOutputTokens,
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
  if (maxOutputTokens !== undefined && (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 32768)) {
    throw new Error("Agent maxOutputTokens must be between 128 and 32768.");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    throw new Error("Agent timeoutMs must be between 1000 and 120000.");
  }

  let routes = resolveAgentModelRoute(role, env);
  if (preferredProvider !== undefined) {
    if (!["gemini", "groq", "cloudflare"].includes(preferredProvider)) {
      throw new Error("Unknown preferred Agent model provider: " + String(preferredProvider));
    }
    const preferredIndex = routes.findIndex((route) => route.provider === preferredProvider);
    if (onlyProvider) {
      if (preferredIndex < 0) throw new Error("Requested Agent provider is not configured: " + preferredProvider);
      routes = [routes[preferredIndex]];
    } else if (preferredIndex >= 0) {
      routes = [
        ...routes.filter((route) => route.provider === preferredProvider),
        ...routes.filter((route) => route.provider !== preferredProvider),
      ];
    }
  }
  const failures = [];
  const unavailableProviders = new Set();
  const classifyFailure = (provider, error) => {
    const status = Number.isInteger(error?.status) ? error.status : null;
    const code = String(error?.providerCode || "");
    if (provider === "cloudflare" && code === "3036") return "daily_quota_exhausted";
    if (provider === "cloudflare" && code === "3040") return "capacity_unavailable";
    if (status === 401 || status === 403) return "authentication_or_permission";
    if (status === 429) return provider === "cloudflare" ? "rate_limit_or_quota" : "rate_limited";
    if (status !== null && status >= 500) return "provider_unavailable";
    if (error?.name === "AbortError" || /timed out|timeout/i.test(String(error?.message || ""))) return "timeout";
    if (/malformed JSON|non-JSON|empty response|non-object JSON/i.test(String(error?.message || ""))) return "malformed_response";
    return "provider_error";
  };
  for (const route of routes) {
    if (unavailableProviders.has(route.provider)) continue;
    try {
      const result = await requestProvider(route, {
        systemPrompt,
        userPrompt,
        maxOutputTokens,
        timeoutMs,
        fetchImpl,
        role,
      });
      if (validateResult) {
        const validation = validateResult(result);
        if (validation !== true) {
          const detail = typeof validation === "string" && validation.trim()
            ? ": " + validation.trim().slice(0, 180)
            : "";
          throw new Error(route.provider + " response failed the Agent role schema" + detail + ".");
        }
      }
      return Object.freeze({
        result,
        provider: route.provider,
        model: route.model,
        attempts: failures.length + 1,
        fallback_used: failures.length > 0,
      });
    } catch (error) {
      const category = classifyFailure(route.provider, error);
      failures.push({
        provider: route.provider,
        model: route.model,
        status: Number.isInteger(error?.status) ? error.status : null,
        provider_code: error?.providerCode || null,
        category,
        message: String(error?.message || "Unknown provider failure").slice(0, 240),
      });
      if (route.provider === "cloudflare" &&
          (category === "daily_quota_exhausted" || category === "authentication_or_permission")) {
        unavailableProviders.add("cloudflare");
      }
      if (route.provider === "gemini" && Number.isInteger(error?.status) &&
          ![400, 404, 429, 500, 502, 503, 504].includes(error.status)) {
        unavailableProviders.add("gemini");
      }
    }
  }
  const error = new Error("All configured Agent model providers failed: " +
    failures.map((failure) => failure.provider + " [" + failure.category + "]: " + failure.message).join(" | "));
  error.failures = failures;
  throw error;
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
  const isCloudflareRequest = url.includes("api.cloudflare.com/client/v4/accounts/") && url.includes("/ai/v1/chat/completions");
  const response = await callAgentJson({
    role,
    systemPrompt,
    userPrompt,
    env,
    fetchImpl,
    timeoutMs,
    ...((body.generationConfig?.maxOutputTokens || body.max_completion_tokens || body.max_tokens)
      ? { maxOutputTokens: body.generationConfig?.maxOutputTokens || body.max_completion_tokens || body.max_tokens }
      : {}),
    ...(isGroqRequest ? { preferredProvider: "groq", onlyProvider: true } : {}),
    ...(isCloudflareRequest ? { preferredProvider: "cloudflare", onlyProvider: true } : {}),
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
    if (!isRecord(item) || !["gemini", "groq", "cloudflare"].includes(item.provider) ||
        !(MODEL_CATALOG[item.provider]?.models || [MODEL_CATALOG[item.provider]?.model]).includes(item.model) || !isRecord(item.result) ||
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
