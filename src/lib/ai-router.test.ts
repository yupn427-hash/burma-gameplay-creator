import { describe, expect, it } from "vitest";
import { resolveAiModelRoute } from "./ai-router";
import { evaluateAiOutput, validateJsonSchema } from "./ai-evaluation";

describe("Multi-AI provider routing", () => {
  it("routes analytical tasks to the configured reasoning provider", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openai", OPENAI_API_KEY: "test-key",
      OPENAI_MODEL_REASONING: "reasoning-model", GEMINI_API_KEY: "gemini-key", AI_MODEL: "gemini-base",
    });
    expect(route.kind).toBe("reasoning");
    expect(route.candidates[0]).toEqual({ provider: "openai", model: "reasoning-model" });
    expect(route.candidates[1]).toEqual({ provider: "gemini", model: "gemini-base" });
  });

  it("routes creative tasks to Anthropic when configured", () => {
    const route = resolveAiModelRoute("creator-script", "write a script", {
      AI_PROVIDER_CREATIVE: "anthropic", ANTHROPIC_API_KEY: "test-key",
      ANTHROPIC_MODEL_CREATIVE: "claude-creative",
    });
    expect(route.kind).toBe("creative");
    expect(route.candidates[0]).toEqual({ provider: "anthropic", model: "claude-creative" });
  });

  it("routes to Cloudflare Workers AI when its binding is available without an API key", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "cloudflare",
      AI: {},
    });
    expect(route.candidates[0]).toEqual({
      provider: "cloudflare",
      model: "@cf/zai-org/glm-4.7-flash",
    });
  });


  it("includes OpenRouter when its secret and model are configured", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openrouter",
      OPENROUTER_API_KEY: "router-test-key",
      OPENROUTER_MODEL_REASONING: "openai/gpt-4o-mini",
    });
    expect(route.candidates[0]).toEqual({ provider: "openrouter", model: "openai/gpt-4o-mini" });
  });

  it("random mode selects every configured provider as a candidate without a fixed primary", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      AI_PROVIDER: "random",
      GEMINI_API_KEY: "gemini-key",
      AI: {},
      OPENROUTER_API_KEY: "router-key",
      OPENROUTER_MODEL: "openai/gpt-4o-mini",
    });
    expect(route.candidates).toHaveLength(3);
    expect(route.candidates.map((candidate) => candidate.provider).sort()).toEqual(["cloudflare", "gemini", "openrouter"]);
  });

  it("routes to Azure AI Foundry when endpoint, key, and deployment are configured", () => {\n    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {\n      AI_PROVIDER_REASONING: "azure-foundry",\n      AZURE_FOUNDRY_API_KEY: "foundry-test-key",\n      AZURE_FOUNDRY_ENDPOINT: "https://sample.services.ai.azure.com",\n      AZURE_FOUNDRY_MODEL_REASONING: "reasoning-deployment",\n    });\n    expect(route.candidates[0]).toEqual({ provider: "azure-foundry", model: "reasoning-deployment" });\n  });\n\n  it("uses Gemini as the backwards-compatible default", () => {
    const route = resolveAiModelRoute("home-game-spotlight", "short input", {
      GEMINI_API_KEY: "gemini-key", AI_MODEL: "gemini-base",
    });
    expect(route.candidates[0]).toEqual({ provider: "gemini", model: "gemini-base" });
  });

  it("skips providers without credentials and falls back to an available provider", () => {
    const route = resolveAiModelRoute("hero-encyclopedia", "short input", {
      AI_PROVIDER_REASONING: "openai", OPENAI_MODEL: "openai-model",
      GEMINI_API_KEY: "gemini-key", AI_MODEL: "gemini-fallback",
    });
    expect(route.candidates).toEqual([{ provider: "gemini", model: "gemini-fallback" }]);
  });

  it("orders configured providers without duplicates", () => {
    const route = resolveAiModelRoute("creator-script", "script", {
      AI_PROVIDER_CREATIVE: "anthropic", AI_FALLBACK_PROVIDERS: "openai,gemini,anthropic",
      ANTHROPIC_API_KEY: "a", ANTHROPIC_MODEL: "claude",
      OPENAI_API_KEY: "o", OPENAI_MODEL: "gpt",
      GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini",
    });
    expect(route.candidates.map((candidate) => candidate.provider)).toEqual(["anthropic", "openai", "gemini"]);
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
