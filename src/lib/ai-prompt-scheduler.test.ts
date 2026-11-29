import { describe, expect, it } from "vitest";
import { selectFairTasks } from "./ai-prompt-scheduler";

describe("fair daily prompt task scheduling", () => {
  it("starts with the most recently active task when no cursor exists", () => {
    expect(selectFairTasks(["caption", "script", "hero"], null, 2)).toEqual(["caption", "script"]);
  });

  it("continues after the previous batch instead of repeatedly selecting the newest tasks", () => {
    expect(selectFairTasks(["caption", "script", "hero", "spotlight"], "script", 2))
      .toEqual(["hero", "spotlight"]);
  });

  it("wraps around the inventory and avoids duplicate tasks", () => {
    expect(selectFairTasks(["caption", "script", "hero", "caption"], "hero", 3))
      .toEqual(["caption", "script", "hero"]);
  });

  it("handles a stale cursor, empty inventory, and invalid limits safely", () => {
    expect(selectFairTasks(["caption", "script"], "removed-task", 1)).toEqual(["caption"]);
    expect(selectFairTasks([], null, 3)).toEqual([]);
    expect(selectFairTasks(["caption"], null, 0)).toEqual([]);
  });

  it("never returns more tasks than are available or the configured limit", () => {
    expect(selectFairTasks(["caption", "script"], null, 6)).toEqual(["caption", "script"]);
  });
});
