import { describe, expect, it } from "vitest";
import { resolvePromptFailureAction } from "./ai-prompt-lifecycle";

describe("AI prompt failure recovery", () => {
  it("records the first failure without changing the active version", () => {
    expect(resolvePromptFailureAction(0, "previous-id"))
      .toEqual({ type: "increment", failureCount: 1 });
  });

  it("rolls back to the previous version after the second consecutive failure", () => {
    expect(resolvePromptFailureAction(1, "previous-id"))
      .toEqual({ type: "rollback", previousVersionId: "previous-id", failureCount: 0 });
  });

  it("disables the overlay after repeated failures when no previous version exists", () => {
    expect(resolvePromptFailureAction(1, null)).toEqual({ type: "disable", failureCount: 0 });
  });

  it("normalizes invalid failure counters safely", () => {
    expect(resolvePromptFailureAction(Number.NaN, "previous-id"))
      .toEqual({ type: "increment", failureCount: 1 });
  });
});
