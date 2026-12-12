import { describe, expect, it } from "vitest";
import { LOCAL_MP4_BUFFER_TARGET_LIMIT } from "./local-video-webcodecs";

describe("local WebCodecs MP4 target safety", () => {
  it("limits in-memory output to 100 MB when OPFS is unavailable", () => {
    expect(LOCAL_MP4_BUFFER_TARGET_LIMIT).toBe(104_857_600);
  });
});
