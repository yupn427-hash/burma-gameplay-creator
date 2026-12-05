import { describe, it, expect } from "vitest";

function validate169Ratio(width: number, height: number): boolean {
  if (height <= 0) return false;
  const ratio = width / height;
  // 16 / 9 is approximately 1.777...
  return Math.abs(ratio - 16 / 9) < 0.01;
}

describe("Video Aspect Ratio Utilities", () => {
  it("validates standard 16:9 landscape resolution correctly", () => {
    expect(validate169Ratio(1920, 1080)).toBe(true);
    expect(validate169Ratio(1280, 720)).toBe(true);
  });

  it("rejects vertical 9:16 or non-landscape resolutions", () => {
    expect(validate169Ratio(1080, 1920)).toBe(false);
    expect(validate169Ratio(1000, 1000)).toBe(false);
  });
});
