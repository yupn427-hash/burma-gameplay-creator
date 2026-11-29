import { describe, expect, it } from "vitest";
import { resolveAiModelRoute } from "./ai-router";
import { evaluateAiOutput } from "./ai-evaluation";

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

  it("uses Gemini as the backwards-compatible default", () => {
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
