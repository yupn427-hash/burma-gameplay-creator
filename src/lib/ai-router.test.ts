import { describe, expect, it } from "vitest";
import { resolveAiModelRoute } from "./ai-router";
import { evaluateAiOutput } from "./ai-evaluation";

describe("AI model routing", () => {
  const env = {
    AI_MODEL: "gemini-default",
    AI_MODEL_FAST: "gemini-fast",
    AI_MODEL_REASONING: "gemini-reasoning",
    AI_MODEL_CREATIVE: "gemini-creative",
  };

  it("routes encyclopedia and analytical tasks to the reasoning model", () => {
    expect(resolveAiModelRoute("hero-encyclopedia", "short input", env)).toEqual({
      kind: "reasoning",
      model: "gemini-reasoning",
      fallbackModel: "gemini-default",
    });
  });

  it("routes creative tasks to the creative model", () => {
    expect(resolveAiModelRoute("creator-script", "write a script", env).model).toBe("gemini-creative");
  });

  it("uses the fast model for ordinary tasks", () => {
    expect(resolveAiModelRoute("home-game-spotlight", "short input", env).model).toBe("gemini-fast");
  });

  it("falls back to the base model when a specialist model is not configured", () => {
    expect(resolveAiModelRoute("hero-encyclopedia", "short input", { AI_MODEL: "gemini-default" })).toEqual({
      kind: "reasoning",
      model: "gemini-default",
    });
  });
});

describe("deterministic AI output evaluation", () => {
  it("passes an output that satisfies the golden constraints", () => {
    const output = JSON.stringify({
      game: "Honor of Kings",
      hero: "Daji",
      overview: "A concise overview.",
    });
    const result = evaluateAiOutput(output, {
      exactKeys: ["game", "hero", "overview"],
      requiredStringPaths: ["game", "hero", "overview"],
      mustInclude: ["Honor of Kings", "Daji"],
      forbiddenText: ["Mobile Legends: Bang Bang"],
    });
    expect(result.passed).toBe(true);
    expect(result.score).toBe(100);
  });

  it("checks Burmese and English script requirements", () => {
    expect(evaluateAiOutput(JSON.stringify({ answer: "မြန်မာဘာသာ" }), {
      requiredScript: "my",
    }).passed).toBe(true);
    expect(evaluateAiOutput(JSON.stringify({ answer: "English only" }), {
      requiredScript: "en",
    }).passed).toBe(true);
    expect(evaluateAiOutput(JSON.stringify({ answer: "မြန်မာဘာသာ" }), {
      requiredScript: "en",
    }).passed).toBe(false);
  });

  it("rejects malformed JSON and wrong item counts", () => {
    expect(evaluateAiOutput("{bad json", {}).passed).toBe(false);
    expect(evaluateAiOutput(JSON.stringify({ items: [] }), {
      exactArrayLengths: { items: 16 },
    }).passed).toBe(false);
  });
});
