import { describe, it, expect } from "vitest";
import { formatCompactCount } from "./format-count";

describe("formatCompactCount", () => {
  it("handles zero correctly", () => {
    expect(formatCompactCount(0, "en")).toBe("0");
    expect(formatCompactCount(0, "my")).toBe("၀");
  });

  it("handles small numbers without suffixes", () => {
    expect(formatCompactCount(42, "en")).toBe("42");
    expect(formatCompactCount(999, "en")).toBe("999");
    expect(formatCompactCount(42, "my")).toBe("၄၂");
  });

  it("formats thousands (K) correctly and trims trailing .0", () => {
    expect(formatCompactCount(1000, "en")).toBe("1K");
    expect(formatCompactCount(1200, "en")).toBe("1.2K");
    expect(formatCompactCount(1500, "en")).toBe("1.5K");
    expect(formatCompactCount(999999, "en")).toBe("1000K");
  });

  it("formats millions (M) correctly", () => {
    expect(formatCompactCount(1_000_000, "en")).toBe("1M");
    expect(formatCompactCount(3_400_000, "en")).toBe("3.4M");
  });

  it("formats billions (B) correctly", () => {
    expect(formatCompactCount(2_000_000_000, "en")).toBe("2B");
    expect(formatCompactCount(2_500_000_000, "en")).toBe("2.5B");
  });

  it("handles negative numbers correctly", () => {
    expect(formatCompactCount(-42, "en")).toBe("-42");
    expect(formatCompactCount(-1200, "en")).toBe("-1.2K");
    expect(formatCompactCount(-3_400_000, "my")).toBe("-၃.၄M");
  });

  it("handles NaN and Infinity safely", () => {
    expect(formatCompactCount(NaN, "en")).toBe("0");
    expect(formatCompactCount(Infinity, "en")).toBe("0");
    expect(formatCompactCount(-Infinity, "my")).toBe("၀");
  });

  it("converts to Burmese digits when locale is my", () => {
    expect(formatCompactCount(1200, "my")).toBe("၁.၂K");
    expect(formatCompactCount(1000, "my")).toBe("၁K");
    expect(formatCompactCount(345, "my")).toBe("၃၄၅");
  });
});
