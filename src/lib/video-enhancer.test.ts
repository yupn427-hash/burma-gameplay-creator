import { describe, expect, it } from "vitest";
import {
  cssFilter,
  DEFAULT_SETTINGS,
  extensionForMime,
  PRESETS,
  sharpenImageData,
  targetDimensions,
} from "./video-enhancer";

describe("video-enhancer", () => {
  it("cssFilter includes brightness/contrast/saturate", () => {
    const f = cssFilter(DEFAULT_SETTINGS);
    expect(f).toContain("brightness(102%)");
    expect(f).toContain("saturate(115%)");
  });

  it("presets are within slider ranges", () => {
    for (const p of PRESETS) {
      expect(p.settings.sharpen).toBeGreaterThanOrEqual(0);
      expect(p.settings.sharpen).toBeLessThanOrEqual(100);
      expect(p.settings.saturation).toBeLessThanOrEqual(200);
    }
  });

  it("targetDimensions upscales short side and keeps even numbers", () => {
    expect(targetDimensions(720, 1280, "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(targetDimensions(1920, 1080, "720p")).toEqual({ width: 1920, height: 1080 });
    expect(targetDimensions(640, 480, "original")).toEqual({ width: 640, height: 480 });
  });

  it("sharpenImageData with amount 0 is a no-op and amount > 0 changes pixels", () => {
    const make = () => {
      const data = new Uint8ClampedArray(3 * 3 * 4).fill(100);
      data[(1 * 3 + 1) * 4] = 200;
      return { width: 3, height: 3, data } as ImageData;
    };
    const untouched = make();
    sharpenImageData(untouched, 0);
    expect(untouched.data[(1 * 3 + 1) * 4]).toBe(200);
    const sharpened = make();
    sharpenImageData(sharpened, 80);
    expect(sharpened.data[(1 * 3 + 1) * 4]).toBeGreaterThan(200);
  });

  it("extensionForMime maps mp4/webm", () => {
    expect(extensionForMime("video/mp4")).toBe("mp4");
    expect(extensionForMime("video/webm;codecs=vp9")).toBe("webm");
  });
});
