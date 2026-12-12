import { describe, expect, it } from "vitest";
import {
  getTimelineDuration,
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

  it("calculates total timeline duration from trimmed clip ranges", () => {
    expect(getTimelineDuration([clip("a", 1, 5), clip("b", 2, 8)])).toBe(10);
  });
});
