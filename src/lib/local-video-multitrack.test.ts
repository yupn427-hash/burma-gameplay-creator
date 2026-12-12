import { describe, expect, it } from "vitest";
import {
  getActiveTextLayer,
  getActiveTextLayers,
  getAudioPlaybackState,
  normalizeAudioSettings,
  validateTextTimelineLayer,
  type TextTimelineLayer,
} from "./local-video-multitrack";

describe("local multi-track timeline", () => {
  it("normalizes audio ranges and clamps settings to safe bounds", () => {
    expect(normalizeAudioSettings({
      startAt: -2, trimStart: -1, trimEnd: 20, volume: 2, fadeIn: 99, fadeOut: -1,
    }, 10)).toEqual({
      startAt: 0, trimStart: 0, trimEnd: 10, sourceDuration: 10,
      volume: 1, fadeIn: 10, fadeOut: 0,
    });
  });

  it("maps timeline positions to source audio time and applies fades", () => {
    const track = normalizeAudioSettings({
      startAt: 5, trimStart: 2, trimEnd: 8, volume: 0.8, fadeIn: 2, fadeOut: 2,
    }, 10);
    expect(getAudioPlaybackState(track, 4).active).toBe(false);
    expect(getAudioPlaybackState(track, 5)).toEqual({ active: true, sourceTime: 2, volume: 0 });
    expect(getAudioPlaybackState(track, 6)).toEqual({ active: true, sourceTime: 3, volume: 0.4 });
    expect(getAudioPlaybackState(track, 8)).toEqual({ active: true, sourceTime: 5, volume: 0.8 });
    expect(getAudioPlaybackState(track, 11)).toEqual({ active: false, sourceTime: 8, volume: 0 });
  });

  it("returns the text layer visible at the current timeline position", () => {
    const layers: TextTimelineLayer[] = [
      { id: "a", text: "Opening", startAt: 0, endAt: 2, fontSize: 24, color: "#ffffff", position: "bottom" },
      { id: "b", text: "Title", startAt: 2, endAt: 5, fontSize: 32, color: "#ffcc00", position: "center" },
    ];
    expect(getActiveTextLayer(layers, 1)?.id).toBe("a");
    expect(getActiveTextLayer(layers, 2)?.id).toBe("b");
    expect(getActiveTextLayer(layers, 5)).toBeNull();
    expect(getActiveTextLayers([...layers, { ...layers[1], id: "c", text: "Overlay" }], 3)).toHaveLength(2);
  });

  it("rejects invalid text layer timing, size, and color", () => {
    const valid: TextTimelineLayer = { id: "a", text: "Title", startAt: 0, endAt: 3, fontSize: 24, color: "#ffffff", position: "bottom" };
    expect(() => validateTextTimelineLayer(valid)).not.toThrow();
    expect(() => validateTextTimelineLayer({ ...valid, endAt: 0 })).toThrow();
    expect(() => validateTextTimelineLayer({ ...valid, fontSize: 120 })).toThrow();
    expect(() => validateTextTimelineLayer({ ...valid, color: "red" })).toThrow();
  });
});
