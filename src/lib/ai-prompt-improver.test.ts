import { describe, expect, it } from "vitest";
import { buildPromptComparisonCases, normalizeCriticEvidence, passesPromptComparison } from "./ai-prompt-improver";

describe("automatic critic evidence", () => {
  it("normalizes valid audited outputs without requiring user feedback", () => {
    expect(normalizeCriticEvidence([
      {
        id: 1,
        audit_result: {
          rating: 5,
          passed: true,
          issues: [],
          promptSuggestions: ["Keep the answer concise."],
          summary: "Clear and useful.",
        },
      },
      {
        id: 2,
        audit_result: {
          rating: 3,
          passed: false,
          issues: ["Timeline omitted the final segment."],
          promptSuggestions: ["Require a continuous timeline."],
          summary: "Incomplete timeline.",
        },
      },
    ])).toEqual([
      {
        rating: 5,
        passed: true,
        issues: [],
        suggestions: ["Keep the answer concise."],
        summary: "Clear and useful.",
      },
      {
        rating: 3,
        passed: false,
        issues: ["Timeline omitted the final segment."],
        suggestions: ["Require a continuous timeline."],
        summary: "Incomplete timeline.",
      },
    ]);
  });

  it("ignores missing, malformed, and out-of-range critic findings", () => {
    expect(normalizeCriticEvidence([
      { id: 1, audit_result: null },
      { id: 2, audit_result: { rating: 0, passed: false } },
      { id: 3, audit_result: { rating: 6, passed: true } },
      { id: 4, audit_result: { rating: 4.5, passed: true } },
    ])).toEqual([]);
  });

  it("does not mark a rating as passed when the critic flags a material issue, even if passed is contradictory", () => {
    const result = normalizeCriticEvidence([
      { id: 1, audit_result: { rating: 5, passed: true, issues: ["Fact check needed"] } },
    ]);
    expect(result[0]?.passed).toBe(false);
    expect(result[0]?.issues).toEqual(["Fact check needed"]);
  });

  it("bounds and filters critic-supplied text", () => {
    const result = normalizeCriticEvidence([
      {
        id: 1,
        audit_result: {
          rating: 4,
          passed: true,
          issues: ["", "x".repeat(400)],
          promptSuggestions: ["  Improve evidence checks.  ", 42],
          summary: "  Useful summary.  ",
        },
      },
    ]);
    expect(result[0]?.issues).toEqual(["x".repeat(240)]);
    expect(result[0]?.suggestions).toEqual(["Improve evidence checks."]);
    expect(result[0]?.summary).toBe("Useful summary.");
  });
});


describe("evidence-based prompt comparison", () => {
  it("turns critic issues and suggestions into bounded regression cases", () => {
    const evidence = normalizeCriticEvidence([
      {
        id: 1,
        audit_result: {
          rating: 2,
          passed: false,
          issues: ["The answer skipped the final timeline segment."],
          promptSuggestions: ["Require a continuous start-to-finish timeline."],
          summary: "Timeline incomplete.",
        },
      },
      {
        id: 2,
        audit_result: {
          rating: 5,
          passed: true,
          issues: [],
          promptSuggestions: ["Preserve concise language."],
          summary: "Clear answer.",
        },
      },
    ]);
    expect(buildPromptComparisonCases(evidence)).toEqual([
      {
        caseId: 1,
        failureMode: "The answer skipped the final timeline segment.; Timeline incomplete.",
        expectedBehavior: "Require a continuous start-to-finish timeline.",
      },
      {
        caseId: 2,
        failureMode: "Clear answer.",
        expectedBehavior: "Preserve concise language.",
      },
    ]);
  });

  it("requires a 93+ score, five-point gains, no risks, and every regression case to pass", () => {
    const passing = {
      score: 95,
      baselineScore: 89,
      passed: true,
      regressionRisks: [],
      caseResults: [{ caseId: 1, passed: true }, { caseId: 2, passed: true }],
    };
    expect(passesPromptComparison(passing, 90, 2)).toBe(true);
    expect(passesPromptComparison({ ...passing, score: 94 }, 90, 2)).toBe(false);
    expect(passesPromptComparison({ ...passing, baselineScore: 91 }, 90, 2)).toBe(false);
    expect(passesPromptComparison({ ...passing, caseResults: [{ caseId: 1, passed: true }] }, 90, 2)).toBe(false);
    expect(passesPromptComparison({ ...passing, caseResults: [{ caseId: 1, passed: true }, { caseId: 2, passed: false }] }, 90, 2)).toBe(false);
    expect(passesPromptComparison({ ...passing, regressionRisks: ["May weaken factuality."] }, 90, 2)).toBe(false);
  });
});
