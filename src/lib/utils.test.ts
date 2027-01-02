import { describe, it, expect } from "vitest";
import { formatVideoDuration } from "./utils";

describe("formatVideoDuration", () => {
  it("formats zero seconds correctly", () => {
    expect(formatVideoDuration(0)).toBe("0:00");
  });

  it("formats normal duration correctly", () => {
    expect(formatVideoDuration(65)).toBe("1:05");
    expect(formatVideoDuration(600)).toBe("10:00");
  });

  it("handles negative values correctly", () => {
    expect(formatVideoDuration(-1)).toBe("0:00");
    expect(formatVideoDuration(-65)).toBe("0:00");
  });

  it("handles invalid and non-number inputs correctly", () => {
    expect(formatVideoDuration(NaN)).toBe("0:00");
    expect(formatVideoDuration(Infinity)).toBe("0:00");
    expect(formatVideoDuration(null)).toBe("0:00");
    expect(formatVideoDuration(undefined)).toBe("0:00");
    expect(formatVideoDuration("65")).toBe("0:00");
  });
});
