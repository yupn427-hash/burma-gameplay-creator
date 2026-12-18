import { describe, expect, it, vi } from "vitest";
import { askJson } from "./ai.server";
import { resolveAiModelRoute } from "./ai-router";
import { evaluateAiOutput, selectTrustedWebSources, validateJsonSchema } from "./ai-evaluation";

describe("Gemini-only provider routing", () => {
  it("uses only the Gemini primary credential when configured", () => {
    const route = resolveAiModelRoute("creator-script", "script", {
      AI_PROVIDER_CREATIVE: "openai",
      AI_FALLBACK_PROVIDERS: "openrouter,cloudflare,openai,anthropic",
      GEMINI_API_KEY: "gemini-primary",
      OPENAI_API_KEY: "openai-key",
      OPENROUTER_API_KEY: "openrouter-key",
      AI: {},
      AI_MODEL: "gemini-test-model",
    });

    expect(route.kind).toBe("creative");
    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-test-model", apiKeySlot: "primary" },
    ]);
  });

  it("never uses a secondary Gemini credential when the primary is configured", () => {
    const route = resolveAiModelRoute("creator-script", "script", {
      GEMINI_API_KEY: "gemini-primary",
      GEMINI_API_KEY_BACKUP: "gemini-secondary",
      AI_MODEL: "gemini-test-model",
      AI_FALLBACK_PROVIDERS: "openrouter,cloudflare,openai",
      OPENAI_API_KEY: "openai-key",
      OPENROUTER_API_KEY: "openrouter-key",
      AI: {},
    });

    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-test-model", apiKeySlot: "primary" },
    ]);
  });

  it("does not use a secondary Gemini credential when the primary is absent", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      GEMINI_API_KEY_BACKUP: "gemini-secondary",
      AI_MODEL: "gemini-test-model",
      AI_PROVIDER: "cloudflare",
      AI: {},
    });

    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-test-model", apiKeySlot: "primary" },
    ]);
  });

  it("returns a Gemini configuration candidate when no Gemini key is configured", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "openai",
      OPENAI_API_KEY: "openai-key",
      AI: {},
    });

    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-3.5-flash-lite", apiKeySlot: "primary" },
    ]);
  });

  it("does not create duplicate candidates from non-Gemini provider settings", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "random",
      AI_FALLBACK_PROVIDERS: "gemini,openrouter,cloudflare,openai",
      GEMINI_API_KEY: "gemini-primary",
      GEMINI_API_KEY_BACKUP: "gemini-backup",
      OPENAI_API_KEY: "openai-key",
      OPENROUTER_API_KEY: "openrouter-key",
      AI: {},
    });

    expect(route.candidates.every((candidate) => candidate.provider === "gemini")).toBe(true);
    expect(route.candidates).toHaveLength(1);
  });
});

describe("cross-provider JSON Schema validation", () => {
  const schema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        minItems: 2,
        maxItems: 2,
        items: {
          type: "object",
          properties: { title: { type: "string" } },
          required: ["title"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  };

  it("accepts valid structured output", () => {
    expect(validateJsonSchema({ items: [{ title: "One" }, { title: "Two" }] }, schema)).toEqual([]);
  });

  it("rejects missing fields, wrong list counts, and extra properties", () => {
    expect(validateJsonSchema({ items: [{ title: "Only one" }] }, schema).length).toBeGreaterThan(0);
    expect(validateJsonSchema({ items: [{ title: "One", extra: true }, { title: "Two" }] }, schema).length).toBeGreaterThan(0);
  });
});

describe("deterministic AI output evaluation", () => {
  it("passes output satisfying golden constraints", () => {
    const result = evaluateAiOutput(JSON.stringify({
      game: "Honor of Kings", hero: "Daji", overview: "A concise overview.",
    }), {
      exactKeys: ["game", "hero", "overview"],
      requiredStringPaths: ["game", "hero", "overview"],
      mustInclude: ["Honor of Kings", "Daji"],
      forbiddenText: ["Mobile Legends: Bang Bang"],
    });
    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
  });

  it("checks Burmese and English script requirements", () => {
    expect(evaluateAiOutput(JSON.stringify({ answer: "မြန်မာဘာသာ" }), { requiredScript: "my" }).passed).toBe(true);
    expect(evaluateAiOutput(JSON.stringify({ answer: "English only" }), { requiredScript: "en" }).passed).toBe(true);
    expect(evaluateAiOutput(JSON.stringify({ answer: "မြန်မာဘာသာ" }), { requiredScript: "en" }).passed).toBe(false);
  });

  it("rejects malformed JSON and wrong item counts", () => {
    expect(evaluateAiOutput("{bad json", {}).passed).toBe(false);
    expect(evaluateAiOutput(JSON.stringify({ items: [] }), { exactArrayLengths: { items: 16 } }).passed).toBe(false);
  });
});

 
describe("retrieved-source citation grounding", () => {
  it("keeps only unique HTTPS sources returned by retrieval", () => {
    expect(selectTrustedWebSources([
      { title: "Official patch notes", url: "https://game.example/patch" },
      { title: "Duplicate", url: "https://game.example/patch" },
      { title: "Insecure", url: "http://game.example/page" },
      { title: "Credential URL", url: "https://user:pass@game.example/page" },
      { title: "Missing URL" },
    ])).toEqual([{ title: "Official patch notes", url: "https://game.example/patch" }]);
  });

  it("preserves only valid publication dates and bounded retrieved excerpts", () => {
    expect(selectTrustedWebSources([
      { title: "Patch 7.40", url: "https://www.dota2.com/patch", publishedAt: "2026-12-05T10:00:00Z", snippet: "Patch 7.40 notes." },
      { title: "Invalid date", url: "https://www.dota2.com/invalid", publishedAt: "2026-02-30", snippet: "No valid date." },
      { title: "Undated source", url: "https://www.dota2.com/undated", snippet: "Stable hero reference." },
    ])).toEqual([
      { title: "Patch 7.40", url: "https://www.dota2.com/patch", publishedAt: "2026-12-05", snippet: "Patch 7.40 notes." },
      { title: "Invalid date", url: "https://www.dota2.com/invalid", snippet: "No valid date." },
      { title: "Undated source", url: "https://www.dota2.com/undated", snippet: "Stable hero reference." },
    ]);
  });

  it("returns no citations when retrieval supplied no sources", () => {
    expect(selectTrustedWebSources([])).toEqual([]);
    expect(selectTrustedWebSources(undefined)).toEqual([]);
  });
});


describe("AI provider error reporting", () => {
  it("preserves safe Gemini 5xx details instead of replacing them with a generic message", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code: 503,
        status: "UNAVAILABLE",
        message: "The service is temporarily unavailable due to a backend outage.",
      },
    }), { status: 503, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    try {
      await expect(askJson(
        "Generate a short gaming narration script.",
        "voiceover-script",
        {
          type: "object",
          properties: { script: { type: "string" } },
          required: ["script"],
          additionalProperties: false,
        },
        {
          runtimeEnv: {
            GEMINI_API_KEY: "test-gemini-key",
            GEMINI_MODEL_CREATIVE: "gemini-test-model",
          },
          onlyProvider: "gemini",
          skipAppRateLimits: true,
        },
      )).rejects.toThrow(/HTTP 503.*UNAVAILABLE.*backend outage/i);

      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
