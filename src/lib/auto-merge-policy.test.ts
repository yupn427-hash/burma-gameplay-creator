import { describe, it, expect } from "vitest";
import { evaluateAutoMergePolicy, PullRequestMetadata, PullRequestData } from "./auto-merge-policy";

describe("evaluateAutoMergePolicy", () => {
  const validMetadata: PullRequestMetadata = {
    runId: "12345",
    branch: "agents/feature-12345",
    testedSha: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
  };

  const validPr: PullRequestData = {
    number: 1,
    baseRefName: "main",
    headRefOid: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
    isDraft: false,
    headRepoFullName: "owner/repo",
    baseRepoFullName: "owner/repo",
    files: ["src/components/Dashboard.tsx"],
    statusChecks: [{ name: "ci", conclusion: "SUCCESS" }],
    requiredChecks: ["ci"],
  };

  it("should allow merge when all conditions are met", () => {
    const result = evaluateAutoMergePolicy(validMetadata, validPr, "12345");
    expect(result.allowed).toBe(true);
  });

  it("should reject when tested SHA does not match PR head OID", () => {
    const pr = { ...validPr, headRefOid: "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3" };
    const result = evaluateAutoMergePolicy(validMetadata, pr, "12345");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Tested SHA does not match");
  });

  it("should reject when PR is from a different repository (fork)", () => {
    const pr = { ...validPr, headRepoFullName: "fork/repo" };
    const result = evaluateAutoMergePolicy(validMetadata, pr, "12345");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Cross-repository PR");
  });

  it("should reject when required CI checks are missing or failed", () => {
    const pr = {
      ...validPr,
      requiredChecks: ["ci", "security-scan"],
      statusChecks: [{ name: "ci", conclusion: "SUCCESS" }],
    };
    const result = evaluateAutoMergePolicy(validMetadata, pr, "12345");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Required check 'security-scan'");
  });

  it("should reject when policy evaluation finds forbidden files", () => {
    const pr = { ...validPr, files: [".github/workflows/malicious.yml"] };
    const result = evaluateAutoMergePolicy(validMetadata, pr, "12345");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Forbidden file path");
  });
});
