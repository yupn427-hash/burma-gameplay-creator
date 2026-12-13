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


import { createTextLayersFromCaptions } from "./local-video-multitrack";

describe("createTextLayersFromCaptions", () => {
  it("maps valid reviewed captions to timed text layers and clamps them to the timeline", () => {
    const layers = createTextLayersFromCaptions([
      { start: -2, end: 3, text: "  မြန်မာစာ  " },
      { start: 8, end: 14, text: "English caption" },
      { start: 4, end: 4, text: "Invalid range" },
      { start: 2, end: 5, text: "   " },
    ], 10, (index) => "caption-import-" + index);

    expect(layers).toEqual([
      {
        id: "caption-import-0",
        text: "မြန်မာစာ",
        startAt: 0,
        endAt: 3,
        fontSize: 28,
        color: "#ffffff",
        position: "bottom",
      },
      {
        id: "caption-import-1",
        text: "English caption",
        startAt: 8,
        endAt: 10,
        fontSize: 28,
        color: "#ffffff",
        position: "bottom",
      },
    ]);
  });

  it("returns no layers for invalid timeline duration or captions outside the timeline", () => {
    expect(createTextLayersFromCaptions([{ start: 11, end: 12, text: "Outside" }], 10, () => "id")).toEqual([]);
    expect(createTextLayersFromCaptions([{ start: 0, end: 1, text: "Caption" }], 0, () => "id")).toEqual([]);
  });
});
