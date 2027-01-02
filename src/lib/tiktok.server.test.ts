import { describe, it, expect } from "vitest";
import { sanitizeHashtag, sanitizeHashtags } from "./tiktok.server";

describe("TikTok Hashtag Sanitization", () => {
  it("adds leading # when missing", () => {
    expect(sanitizeHashtag("burmese")).toBe("#burmese");
    expect(sanitizeHashtag("မြန်မာ")).toBe("#မြန်မာ");
  });

  it("normalizes multiple leading # symbols to a single #", () => {
    expect(sanitizeHashtag("##trending")).toBe("#trending");
    expect(sanitizeHashtag("###foryou")).toBe("#foryou");
  });

  it("removes spaces within individual hashtags", () => {
    expect(sanitizeHashtag("myanmar tiktok")).toBe("#myanmartiktok");
    expect(sanitizeHashtag("#funny video")).toBe("#funnyvideo");
    expect(sanitizeHashtag("   ##content creator   ")).toBe("#contentcreator");
  });

  it("handles mixed Burmese and English hashtag strings or arrays", () => {
    const batch = "#trending မြန်မာပြည် tiktok #funny video";
    const result = sanitizeHashtags(batch);
    expect(result).toEqual([
      "#trending",
      "#မြန်မာပြည်",
      "#tiktok",
      "#funnyvideo",
    ]);
  });

  it("handles array input with duplicate removal", () => {
    const arrayInput = ["#test", "test", "##test", "spaces inside"];
    const result = sanitizeHashtags(arrayInput);
    expect(result).toEqual([
      "#test",
      "#spacesinside",
    ]);
  });
});
