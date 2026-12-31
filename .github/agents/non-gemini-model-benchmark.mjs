import fs from "node:fs/promises";

const PROVIDERS = {
  groq: {
    credential: () => process.env.GROQ_API_KEY,
    endpoint: () => "https://api.groq.com/openai/v1/chat/completions",
    models: [
      { id: "openai/gpt-oss-120b", reasoning_effort: "medium" },
      { id: "openai/gpt-oss-20b", reasoning_effort: "medium" },
      { id: "qwen/qwen3.8-27b", reasoning_effort: "medium" },
    ],
  },
  cloudflare: {
    credential: () => process.env.CLOUDFLARE_AI_API_TOKEN,
    endpoint: () => {
      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || "";
      if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("CLOUDFLARE_ACCOUNT_ID is missing or invalid.");
      return "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/ai/v1/chat/completions";
    },
    models: [
      { id: "@cf/zai-org/glm-4.7-flash" },
      { id: "@cf/google/gemma-4-26b-a4b-it" },
      { id: "@cf/qwen/qwen3.8-27b" },
    ],
  },
};

const SYSTEM_PROMPT = [
  "You are being evaluated on correctness, coding, and strict structured output.",
  "Return exactly one JSON object, with no Markdown fences or extra prose.",
  'Required keys: "calculation" (number), "normalized_tags" (array of strings), "function_code" (string), "explanation" (string).',
  "The calculation must evaluate 17 * 19 + 23.",
  'Normalize this input array [" Beta ", "alpha", "beta", ""] by trimming, lowercasing, removing empty values, deduplicating, and sorting alphabetically.',
  "In function_code, provide a complete TypeScript function normalizeTags(input: string[]): string[] implementing exactly those rules.",
  "Keep the explanation to one short sentence.",
].join("\n");

function scoreOutput(content) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { json_valid: false, calculation_correct: false, tags_correct: false, code_checks_passed: false, passed: false };
  }
  const code = typeof parsed.function_code === "string" ? parsed.function_code : "";
  const codeChecks = [
    /function\s+normalizeTags\s*\(/.test(code),
    /\.trim\s*\(/.test(code),
    /\.toLowerCase\s*\(/.test(code),
    /new\s+Set|\.filter\s*\(/.test(code),
    /\.sort\s*\(/.test(code),
  ];
  const tags = Array.isArray(parsed.normalized_tags) ? parsed.normalized_tags : [];
  const tagsCorrect = JSON.stringify(tags) === JSON.stringify(["alpha", "beta"]);
  const calculationCorrect = parsed.calculation === 346;
  const codeChecksPassed = codeChecks.every(Boolean);
  return {
    json_valid: true,
    calculation_correct: calculationCorrect,
    tags_correct: tagsCorrect,
    code_checks_passed: codeChecksPassed,
    code_check_count: codeChecks.filter(Boolean).length,
    passed: calculationCorrect && tagsCorrect && codeChecksPassed,
  };
}

function safeUsage(usage) {
  if (!usage || typeof usage !== "object") return null;
  const allowed = ["prompt_tokens", "completion_tokens", "total_tokens", "input_tokens", "output_tokens", "neurons"];
  const result = {};
  for (const key of allowed) {
    const value = usage[key];
    if (typeof value === "number" && Number.isFinite(value)) result[key] = value;
  }
  return Object.keys(result).length ? result : null;
}

async function testModel(provider, model) {
  const config = PROVIDERS[provider];
  const token = config.credential();
  const endpoint = config.endpoint();
  const headers = { "Content-Type": "application/json", Authorization: "Bearer " + token };
  const body = {
    model: model.id,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: "Complete the requested evaluation task and return the required JSON object." },
    ],
    temperature: 0.1,
    ...(provider === "groq" ? { reasoning_effort: model.reasoning_effort, response_format: { type: "json_object" } } : {}),
  };
  const started = Date.now();
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const elapsedMs = Date.now() - started;
    const raw = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = provider === "cloudflare"
        ? raw?.errors?.[0]?.message || raw?.message
        : raw?.error?.message || raw?.message;
      return {
        provider, model: model.id, status: "http_error", http_status: response.status,
        elapsed_ms: elapsedMs,
        error: String(providerMessage || "Provider returned a non-success response.").slice(0, 400),
        rate_limit: {
          remaining_requests: response.headers.get("x-ratelimit-remaining-requests"),
          remaining_tokens: response.headers.get("x-ratelimit-remaining-tokens"),
          retry_after: response.headers.get("retry-after"),
        },
      };
    }
    const choice = raw?.choices?.[0];
    const content = typeof choice?.message?.content === "string" ? choice.message.content : "";
    const usage = safeUsage(raw?.usage);
    return {
      provider, model: model.id, status: "success", http_status: response.status,
      elapsed_ms: elapsedMs, finish_reason: choice?.finish_reason || null,
      usage, usage_reported: usage !== null,
      score: scoreOutput(content),
      rate_limit: {
        remaining_requests: response.headers.get("x-ratelimit-remaining-requests"),
        remaining_tokens: response.headers.get("x-ratelimit-remaining-tokens"),
        retry_after: response.headers.get("retry-after"),
      },
      response_preview: content.slice(0, 1800),
    };
  } catch (error) {
    return {
      provider, model: model.id, status: "request_error",
      elapsed_ms: Date.now() - started,
      error: String(error?.name === "TimeoutError" ? "Request timed out after 120 seconds." : error?.message || "Request failed.").slice(0, 400),
    };
  }
}

const selected = process.env.BENCHMARK_PROVIDERS || "both";
const providers = selected === "both" ? ["groq", "cloudflare"] : [selected];
if (providers.some((provider) => !Object.hasOwn(PROVIDERS, provider))) {
  throw new Error("BENCHMARK_PROVIDERS must be both, groq, or cloudflare.");
}

const results = [];
for (const provider of providers) {
  const config = PROVIDERS[provider];
  if (!config.credential()) {
    results.push({ provider, status: "skipped", reason: "Required provider credential is not configured." });
    continue;
  }
  let endpoint;
  try {
    endpoint = config.endpoint();
  } catch (error) {
    results.push({ provider, status: "skipped", reason: error.message });
    continue;
  }
  void endpoint;
  for (const model of config.models) {
    console.log("Testing " + provider + " model " + model.id);
    const result = await testModel(provider, model);
    results.push(result);
    console.log(JSON.stringify({
      provider: result.provider, model: result.model, status: result.status,
      http_status: result.http_status ?? null, elapsed_ms: result.elapsed_ms ?? null,
      score: result.score ?? null, usage_reported: result.usage_reported ?? false,
    }));
  }
}

const completed = results.filter((result) => result.status === "success");
const passed = completed.filter((result) => result.score?.passed);
const report = {
  generated_at: new Date().toISOString(),
  scope: "Non-Gemini Free Tier smoke benchmark; no fallback and no retry.",
  total_models: results.filter((result) => result.model).length,
  successful_requests: completed.length,
  failed_requests: results.filter((result) => ["http_error", "request_error"].includes(result.status)).length,
  skipped_providers: results.filter((result) => result.status === "skipped"),
  passed_models: passed.length,
  results,
};
await fs.mkdir("/tmp", { recursive: true });
const reportSuffix = process.env.BENCHMARK_REPORT_SUFFIX || "combined";
await fs.writeFile("/tmp/non-gemini-model-benchmark-" + reportSuffix + ".json", JSON.stringify(report, null, 2) + "\n");
const lines = [
  "# Non-Gemini model benchmark",
  "",
  "Generated: " + report.generated_at,
  "",
  "| Provider | Model | Status | HTTP | Latency | JSON | Calculation | Tags | Code checks | Usage |",
  "|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
];
for (const result of results) {
  const score = result.score || {};
  lines.push("| " + [
    result.provider || "-", result.model || "-", result.status,
    result.http_status ?? "-", result.elapsed_ms == null ? "-" : result.elapsed_ms + " ms",
    score.json_valid == null ? "-" : score.json_valid ? "pass" : "fail",
    score.calculation_correct == null ? "-" : score.calculation_correct ? "pass" : "fail",
    score.tags_correct == null ? "-" : score.tags_correct ? "pass" : "fail",
    score.code_checks_passed == null ? "-" : score.code_checks_passed ? "pass" : "fail",
    result.usage_reported ? JSON.stringify(result.usage) : "not reported",
  ].join(" | ") + "|");
}
lines.push("", "Successful requests: " + report.successful_requests, "Passed model checks: " + report.passed_models, "Failed requests: " + report.failed_requests, "");
for (const result of results.filter((item) => item.error || item.reason)) {
  lines.push("- " + (result.provider || "") + " " + (result.model || "") + ": " + (result.error || result.reason));
}
await fs.writeFile("/tmp/non-gemini-model-benchmark-" + reportSuffix + ".md", lines.join("\n") + "\n");
if (!completed.length) {
  if (process.env.BENCHMARK_OPTIONAL_PROVIDER === "true") {
    console.log("::warning::Optional benchmark provider is unavailable; its active routing remains disabled.");
  } else {
    process.exitCode = 1;
  }
}
