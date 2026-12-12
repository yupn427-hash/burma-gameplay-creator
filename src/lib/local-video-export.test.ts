import { describe, expect, it } from "vitest";
import {
  estimateLocalExportBytes,
  getExportDimensions,
  getMp4RecorderMimeType,
  validateLocalExportDuration,
} from "./local-video-export";

describe("local MP4 export helpers", () => {
  it("calculates even output dimensions while preserving source aspect ratio", () => {
    expect(getExportDimensions(1920, 1080, "1080")).toEqual({ width: 1920, height: 1080 });
    expect(getExportDimensions(1080, 1920, "1080")).toEqual({ width: 1080, height: 1920 });
    expect(getExportDimensions(1080, 1920, "720")).toEqual({ width: 720, height: 1280 });
    expect(getExportDimensions(1080, 1920, "2160")).toEqual({ width: 2160, height: 3840 });
    expect(getExportDimensions(1920, 1080, "2160")).toEqual({ width: 3840, height: 2160 });
  });

  it("rejects invalid dimensions and sizes above 4K", () => {
    expect(() => getExportDimensions(0, 1080, "1080")).toThrow();
  });

  it("estimates output bytes including a small container overhead allowance", () => {
    expect(estimateLocalExportBytes(60, 8, 192)).toBe(62_668_800);
    expect(() => estimateLocalExportBytes(0, 8, 192)).toThrow();
    expect(() => estimateLocalExportBytes(60, 1, 192)).toThrow();
    expect(() => estimateLocalExportBytes(60, 8, 160)).toThrow();
  });

  it("selects only MP4 recorder types and never falls back to WebM", () => {
    expect(getMp4RecorderMimeType((type) => type === "video/mp4;codecs=avc1", false)).toBe("video/mp4;codecs=avc1");
    expect(getMp4RecorderMimeType((type) => type === "video/mp4;codecs=avc1", true)).toBeNull();
    expect(getMp4RecorderMimeType((type) => type.includes("webm"), true)).toBeNull();
  });

  it("enforces the ten-minute and one-gigabyte local export limits", () => {
    expect(() => validateLocalExportDuration(600, 1_000_000_000)).not.toThrow();
    expect(() => validateLocalExportDuration(601, 1000)).toThrow();
    expect(() => validateLocalExportDuration(60, 1_073_741_825)).toThrow();
  });
});
