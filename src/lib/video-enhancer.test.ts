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
    expect(f).toContain("saturate(");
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

import {
  autoEnhanceSettings,
  estimateFileSizeMB,
  frameStatsFromPixels,
  normalizeSettings,
  recommendedBitrate,
} from "./video-enhancer";

describe("video-enhancer v2", () => {
  it("normalizeSettings clamps and fills defaults", () => {
    const s = normalizeSettings({ sharpen: 999, warmth: -999 });
    expect(s.sharpen).toBe(100);
    expect(s.warmth).toBe(-50);
    expect(s.contrast).toBeGreaterThanOrEqual(50);
    expect(normalizeSettings(null).sharpen).toBeGreaterThan(0);
  });

  it("autoEnhance boosts dark flat dull frames more than bright colorful ones", () => {
    const dark = autoEnhanceSettings({ meanLuma: 0.18, lumaStdDev: 0.06, meanSaturation: 0.1 });
    const bright = autoEnhanceSettings({ meanLuma: 0.55, lumaStdDev: 0.28, meanSaturation: 0.6 });
    expect(dark.brightness).toBeGreaterThan(bright.brightness);
    expect(dark.contrast).toBeGreaterThan(bright.contrast);
    expect(dark.saturation).toBeGreaterThan(bright.saturation);
    expect(dark.smoothing).toBeGreaterThan(bright.smoothing);
  });

  it("frameStatsFromPixels measures a gray frame", () => {
    const data = new Uint8ClampedArray(100 * 4).fill(128);
    const stats = frameStatsFromPixels(data);
    expect(stats.meanLuma).toBeCloseTo(0.5, 1);
    expect(stats.meanSaturation).toBeCloseTo(0, 2);
  });

  it("recommendedBitrate grows with resolution and estimateFileSizeMB works", () => {
    expect(recommendedBitrate(1080, 1920, 30)).toBeGreaterThan(recommendedBitrate(720, 1280, 30));
    expect(estimateFileSizeMB(16_000_000, 60)).toBe(120);
    expect(targetDimensions(720, 1280, "2160p")).toEqual({ width: 2160, height: 3840 });
  });
});

import { capExportDimensions, recorderMimeCandidates } from "./video-enhancer";

describe("video-enhancer export hardening", () => {
  it("forces even dimensions for original size (Android encoder requirement)", () => {
    expect(targetDimensions(719, 1279, "original")).toEqual({ width: 720, height: 1280 });
  });

  it("caps mobile export at 1080p short side, desktop at 2160p", () => {
    expect(capExportDimensions(2160, 3840, true)).toEqual({
      width: 1080,
      height: 1920,
      capped: true,
    });
    expect(capExportDimensions(1080, 1920, true).capped).toBe(false);
    expect(capExportDimensions(2160, 3840, false).capped).toBe(false);
  });

  it("bitrate stays within phone encoder limits", () => {
    expect(recommendedBitrate(1080, 1920, 30)).toBeLessThanOrEqual(12_000_000);
    expect(recommendedBitrate(2160, 3840, 30)).toBeLessThanOrEqual(24_000_000);
  });

  it("recorderMimeCandidates is empty without MediaRecorder", () => {
    expect(recorderMimeCandidates()).toEqual([]);
  });
});

import {
  exportBitrateLadder,
  progressPercent,
  retryDimensions,
  sanitizeFileBase,
  snapFps,
} from "./video-enhancer";

describe("video-enhancer export v2", () => {
  it("snapFps snaps to common rates and defaults to 30", () => {
    expect(snapFps(59.94)).toBe(60);
    expect(snapFps(29.97)).toBe(30);
    expect(snapFps(23.976)).toBe(24);
    expect(snapFps(0)).toBe(30);
    expect(snapFps(Number.NaN)).toBe(30);
  });

  it("exportBitrateLadder is descending and de-duplicated", () => {
    const ladder = exportBitrateLadder(1080, 1920, 60);
    expect(ladder.length).toBeGreaterThan(1);
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]!).toBeLessThan(ladder[i - 1]!);
    expect(ladder[0]).toBe(recommendedBitrate(1080, 1920, 60));
  });

  it("retryDimensions caps short side at 720p with even sizes", () => {
    expect(retryDimensions(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(retryDimensions(720, 1280)).toEqual({ width: 720, height: 1280 });
    expect(retryDimensions(1920, 1080)).toEqual({ width: 1280, height: 720 });
  });

  it("sanitizeFileBase strips extension and unsafe characters", () => {
    expect(sanitizeFileBase("my/clip:name.mp4")).toBe("my-clip-name");
    expect(sanitizeFileBase(null)).toBe("video");
    expect(sanitizeFileBase(".mp4")).toBe("video");
  });

  it("progressPercent handles unknown duration", () => {
    expect(progressPercent(30, 60)).toBe(50);
    expect(progressPercent(90, 60)).toBe(100);
    expect(progressPercent(10, Number.POSITIVE_INFINITY)).toBeNull();
    expect(progressPercent(10, 0)).toBeNull();
  });
});
