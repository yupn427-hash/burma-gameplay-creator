import { describe, expect, it } from "vitest";
import { getReferencedVideoFiles } from "./local-video-project-storage";

describe("local video project storage", () => {
  it("keeps only source files referenced by remaining timeline clips", () => {
    const files = { keep: { name: "keep.mp4" }, unused: { name: "unused.mp4" } };
    const result = getReferencedVideoFiles([{ sourceKey: "keep" }, { sourceKey: "keep" }], files);
    expect(result).toEqual({ keep: files.keep });
  });

  it("returns an empty file map when the timeline has no clips", () => {
    expect(getReferencedVideoFiles([], { unused: { name: "unused.mp4" } })).toEqual({});
  });

  it("ignores clip references whose source file is missing", () => {
    expect(getReferencedVideoFiles([{ sourceKey: "missing" }], {})).toEqual({});
  });
});
