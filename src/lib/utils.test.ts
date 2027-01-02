import { describe, it, expect } from "vitest";
import { formatVideoDuration } from "./utils";

describe("formatVideoDuration", () => {
  it("formats 0 seconds as 0:00", () => {
    expect(formatVideoDuration(0)).toBe("0:00");
  });

  it("formats 65 seconds as 1:05", () => {
    expect(formatVideoDuration(65)).toBe("1:05");
  });

  it("formats 600 seconds as 10:00", () => {
    expect(formatVideoDuration(600)).toBe("10:00");
  });

  it("returns 0:00 for negative values", () => {
    expect(formatVideoDuration(-5)).toBe("0:00");
    expect(formatVideoDuration(-65)).toBe("0:00");
  });

  it("returns 0:00 for invalid inputs", () => {
    expect(formatVideoDuration(NaN)).toBe("0:00");
    expect(formatVideoDuration(Infinity)).toBe("0:00");
    expect(formatVideoDuration(null as any)).toBe("0:00");
    expect(formatVideoDuration(undefined as any)).toBe("0:00");
    expect(formatVideoDuration("65" as any)).toBe("0:00");
  });
});
