import { describe, expect, it } from "vitest";
import {
  getTimelineDuration,
  getTimelineClipDuration,
  getClipFilterCss,
  getClipSpeed,
  getClipVideoVolume,
  getClipTransform,
  getClipPreviewTransformCss,
  getClipTransitionOpacity,
  getClipTransitionMotion,
  validateClipSpeed,
  getTimelineClipAtTime,
  getTimelineClipStart,
  moveTimelineClip,
  removeTimelineClip,
  splitTimelineClip,
  trimTimelineClip,
  type TimelineClip,
} from "./local-video-timeline";

const clip = (id: string, start = 0, end = 10): TimelineClip => ({
  id,
  name: id + ".mp4",
  sourceKey: "source-" + id,
  start,
  end,
  sourceDuration: 10,
});

describe("local video timeline", () => {
  it("trims a clip without changing its source metadata", () => {
    expect(trimTimelineClip(clip("a"), 2, 8)).toMatchObject({ start: 2, end: 8, sourceDuration: 10 });
  });

  it("rejects invalid trim boundaries", () => {
    expect(() => trimTimelineClip(clip("a"), -1, 8)).toThrow();
    expect(() => trimTimelineClip(clip("a"), 2, 11)).toThrow();
    expect(() => trimTimelineClip(clip("a"), 5, 5)).toThrow();
  });

  it("splits a clip into two contiguous parts", () => {
    const [first, second] = splitTimelineClip(clip("a", 1, 9), 4, "b");
    expect(first).toMatchObject({ id: "a", start: 1, end: 4 });
    expect(second).toMatchObject({ id: "b", start: 4, end: 9, sourceKey: "source-a" });
  });

  it("rejects split positions outside the clip", () => {
    expect(() => splitTimelineClip(clip("a"), 0, "b")).toThrow();
    expect(() => splitTimelineClip(clip("a"), 10, "b")).toThrow();
  });

  it("reorders and removes clips without mutating the input", () => {
    const clips = [clip("a"), clip("b"), clip("c")];
    expect(moveTimelineClip(clips, "b", 1).map((item) => item.id)).toEqual(["a", "c", "b"]);
    expect(clips.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(removeTimelineClip(clips, "b").map((item) => item.id)).toEqual(["a", "c"]);
  });

  it("maps timeline time across sequential clips", () => {
    const clips = [clip("a", 2, 5), clip("b", 1, 6)];
    expect(getTimelineClipStart(clips, "b")).toBe(3);
    expect(getTimelineClipAtTime(clips, 0)).toEqual({ clip: clips[0], offset: 0 });
    expect(getTimelineClipAtTime(clips, 4)).toEqual({ clip: clips[1], offset: 1 });
    expect(getTimelineClipAtTime(clips, 8)).toEqual({ clip: clips[1], offset: 5 });
    expect(getTimelineClipAtTime(clips, 8.01)).toBeNull();
  });

  it("calculates timeline duration using clip playback speed", () => {
    const fast = { ...clip("fast", 0, 10), speed: 2 };
    const slow = { ...clip("slow", 0, 10), speed: 0.5 };
    expect(getClipSpeed(fast)).toBe(2);
    expect(getTimelineClipDuration(fast)).toBe(5);
    expect(getTimelineClipDuration(slow)).toBe(20);
    expect(getTimelineDuration([fast, slow])).toBe(25);
    expect(getTimelineClipStart([fast, slow], "slow")).toBe(5);
    expect(getTimelineClipAtTime([fast, slow], 7)).toEqual({ clip: slow, offset: 2 });
  });

  it("normalizes crop, rotation, mirror and pan settings", () => {
    const transform = getClipTransform({ ...clip("transform"), rotation: 90, mirrorHorizontal: true, zoom: 1.5, panX: 0.5, panY: -0.5 });
    expect(transform).toEqual({ rotation: 90, mirrorHorizontal: true, mirrorVertical: false, zoom: 1.5, panX: 0.5, panY: -0.5 });
    expect(getClipTransform({ ...clip("invalid-transform"), rotation: 45, zoom: 8, panX: 4 })).toMatchObject({ rotation: 0, zoom: 2, panX: 1 });
    expect(getClipTransform({ ...clip("no-zoom-pan"), zoom: 1, panX: 0.8, panY: -0.8 })).toMatchObject({ panX: 0, panY: 0 });
  });

  it("fits rotated preview dimensions and includes mirror and crop transform", () => {
    const css = getClipPreviewTransformCss({ ...clip("portrait"), rotation: 90, zoom: 1.5, panX: 0.5, mirrorVertical: true }, 1080, 1920, 1280, 720);
    expect(css).toContain("rotate(90deg)");
    expect(css).toContain("scaleX(1) scaleY(-1)");
    expect(css).toContain("translate(12.5%, 0%)");
  });

  it("normalizes original video audio volume and mute state", () => {
    expect(getClipVideoVolume(clip("default"))).toBe(1);
    expect(getClipVideoVolume({ ...clip("quiet"), videoVolume: 0.25 })).toBe(0.25);
    expect(getClipVideoVolume({ ...clip("muted"), videoMuted: true, videoVolume: 1 })).toBe(0);
    expect(getClipVideoVolume({ ...clip("invalid"), videoVolume: 4 })).toBe(1);
  });

  it("defaults invalid persisted speeds to normal speed and validates user settings", () => {
    expect(getClipSpeed({ ...clip("bad"), speed: 8 })).toBe(1);
    expect(() => validateClipSpeed(0.1)).toThrow();
    expect(() => validateClipSpeed(2.1)).toThrow();
    expect(() => validateClipSpeed(1.5)).not.toThrow();
  });

  it("returns stable CSS filters for supported presets", () => {
    expect(getClipFilterCss("none")).toBe("none");
    expect(getClipFilterCss("grayscale")).toBe("grayscale(1)");
    expect(getClipFilterCss("cinematic")).toContain("contrast");
  });

  it("calculates fade-through-black opacity using timeline time at clip speed", () => {
    const item = { ...clip("fade", 0, 10), speed: 2, transitionIn: 1, transitionOut: 1 };
    expect(getClipTransitionOpacity(item, 0)).toBe(1);
    expect(getClipTransitionOpacity(item, 1)).toBe(0.5);
    expect(getClipTransitionOpacity(item, 2)).toBe(0);
    expect(getClipTransitionOpacity(item, 8)).toBe(0);
    expect(getClipTransitionOpacity(item, 9)).toBe(0.5);
    expect(getClipTransitionOpacity(item, 10)).toBe(1);
  });

  it("calculates zoom and slide transition motion without a black fade", () => {
    const zoom = { ...clip("zoom"), transitionEffect: "zoom" as const, transitionIn: 1, transitionOut: 1 };
    expect(getClipTransitionMotion(zoom, 0).scale).toBeCloseTo(1.12);
    expect(getClipTransitionMotion(zoom, 1).scale).toBe(1);
    expect(getClipTransitionMotion(zoom, 9).scale).toBe(1);
    expect(getClipTransitionMotion(zoom, 10).scale).toBeCloseTo(1.12);
    expect(getClipTransitionOpacity(zoom, 0)).toBe(0);

    const slideLeft = { ...clip("slide-left"), transitionEffect: "slide-left" as const, transitionIn: 1, transitionOut: 1 };
    expect(getClipTransitionMotion(slideLeft, 0).translateX).toBe(-100);
    expect(getClipTransitionMotion(slideLeft, 1).translateX).toBe(0);
    expect(getClipTransitionMotion(slideLeft, 10).translateX).toBe(100);

    const slideRight = { ...clip("slide-right"), transitionEffect: "slide-right" as const, transitionIn: 1, transitionOut: 1 };
    expect(getClipTransitionMotion(slideRight, 0).translateX).toBe(100);
    expect(getClipTransitionMotion(slideRight, 10).translateX).toBe(-100);
  });

  it("calculates total timeline duration from trimmed clip ranges", () => {
    expect(getTimelineDuration([clip("a", 1, 5), clip("b", 2, 8)])).toBe(10);
  });
});
