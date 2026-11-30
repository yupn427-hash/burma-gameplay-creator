import { describe, expect, it } from "vitest";
import { CLOUDFLARE_FREE_MODELS, DEFAULT_OPENROUTER_MODEL, resolveAiModelRoute } from "./ai-router";
import { evaluateAiOutput, selectTrustedWebSources, validateJsonSchema } from "./ai-evaluation";

describe("Multi-AI provider routing", () => {
  it("routes analytical tasks to the configured reasoning provider", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openai", OPENAI_API_KEY: "test-key",
      OPENAI_MODEL_REASONING: "reasoning-model", GEMINI_API_KEY: "gemini-key", AI_MODEL: "gemini-base",
    });
    expect(route.kind).toBe("reasoning");
    expect(route.candidates[0]).toEqual({ provider: "openai", model: "reasoning-model" });
    expect(route.candidates[1]).toEqual({ provider: "gemini", model: "gemini-base", apiKeySlot: "primary" });
  });

  it("routes to Cloudflare Workers AI when its binding is available without an API key", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "cloudflare",
      AI: {},
    });
    expect(route.candidates.map((candidate) => candidate.model)).toEqual([...CLOUDFLARE_FREE_MODELS]);
  });


  it("includes OpenRouter when its secret and model are configured", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openrouter",
      OPENROUTER_API_KEY: "router-test-key",
      OPENROUTER_MODEL_REASONING: "openai/gpt-4o-mini",
    });
    expect(route.candidates[0]).toEqual({ provider: "openrouter", model: "openai/gpt-4o-mini" });
  });


  it("pins OpenRouter to a named free model when no model is configured", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: "router-key",
    });
    expect(route.candidates[0]).toEqual({ provider: "openrouter", model: DEFAULT_OPENROUTER_MODEL });
  });

  it("replaces the dynamic OpenRouter free router alias with the pinned model", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: "router-key", OPENROUTER_MODEL: "openrouter/free",
    });
    expect(route.candidates[0]).toEqual({ provider: "openrouter", model: DEFAULT_OPENROUTER_MODEL });
  });

  it("random mode selects every configured provider as a candidate without a fixed primary", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "random",
      GEMINI_API_KEY: "gemini-key",
      AI: {},
      OPENROUTER_API_KEY: "router-key",
      OPENROUTER_MODEL: "openai/gpt-4o-mini",
    });
    expect(route.candidates).toHaveLength(4);
    expect(route.candidates.filter((candidate) => candidate.provider === "cloudflare")).toHaveLength(2);
    expect(route.candidates.map((candidate) => candidate.provider).sort()).toEqual(["cloudflare", "cloudflare", "gemini", "openrouter"]);
  });

  it("rotates only across the configured Cloudflare free models", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "cloudflare", AI: {},
    });
    expect(route.candidates).toHaveLength(CLOUDFLARE_FREE_MODELS.length);
    expect(route.candidates.every((candidate) => candidate.provider === "cloudflare")).toBe(true);
    expect(route.candidates.map((candidate) => candidate.model)).toEqual([...CLOUDFLARE_FREE_MODELS]);
  });

  it("keeps Cloudflare-only configuration isolated from other configured providers", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "cloudflare", AI_FALLBACK_PROVIDERS: "cloudflare", AI: {},
      GEMINI_API_KEY: "gemini-key", OPENROUTER_API_KEY: "router-key",
    });
    expect(route.candidates.every((candidate) => candidate.provider === "cloudflare")).toBe(true);
    expect(route.candidates).toHaveLength(CLOUDFLARE_FREE_MODELS.length);
  });

  it("uses Gemini as the backwards-compatible default and orders OpenRouter before other fallbacks", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      GEMINI_API_KEY: "gemini-key", OPENROUTER_API_KEY: "router-key", 
      AI: {},
      AI_MODEL: "gemini-base",
    });
    expect(route.candidates[0]).toEqual({ provider: "gemini", model: "gemini-base", apiKeySlot: "primary" });
    expect(route.candidates[1]).toEqual({ provider: "openrouter", model: DEFAULT_OPENROUTER_MODEL });
    expect(route.candidates[2].provider).toBe("cloudflare");
  });

  it("tries the Gemini backup credential immediately after the primary credential", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      GEMINI_API_KEY: "primary-key",
      GEMINI_API_KEY_BACKUP: "backup-key",
      AI_MODEL: "gemini-base",
      AI_FALLBACK_PROVIDERS: "gemini",
    });
    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-base", apiKeySlot: "primary" },
      { provider: "gemini", model: "gemini-base", apiKeySlot: "backup" },
    ]);
  });

  it("uses the backup Gemini credential when the primary is absent", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      GEMINI_API_KEY_BACKUP: "backup-key",
      AI_MODEL: "gemini-base",
      AI_FALLBACK_PROVIDERS: "gemini",
    });
    expect(route.candidates).toEqual([
      { provider: "gemini", model: "gemini-base", apiKeySlot: "backup" },
    ]);
  });

  it("skips providers without credentials and falls back to an available provider", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openai", OPENAI_MODEL: "openai-model",
      GEMINI_API_KEY: "gemini-key", AI_MODEL: "gemini-fallback",
    });
    expect(route.candidates).toEqual([{ provider: "gemini", model: "gemini-fallback", apiKeySlot: "primary" }]);
  });

  it("orders configured providers without duplicates", () => {
    const route = resolveAiModelRoute("creator-script", "script", {
      AI_PROVIDER_CREATIVE: "openai", AI_FALLBACK_PROVIDERS: "openai,gemini",
      OPENAI_API_KEY: "o", OPENAI_MODEL: "gpt",
      GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini",
    });
    expect(route.candidates.map((candidate) => candidate.provider)).toEqual(["openai", "gemini"]);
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

  it("returns no citations when retrieval supplied no sources", () => {
    expect(selectTrustedWebSources([])).toEqual([]);
    expect(selectTrustedWebSources(undefined)).toEqual([]);
  });
});
