import { describe, expect, it } from "vitest";
import { createManualSubtitleSegment, parseSubtitleFileContent, parseSubtitleTimestamp } from "./subtitle-local";

describe("subtitle-local", () => {
  it("parses SRT and VTT timestamps accurately", () => {
    expect(parseSubtitleTimestamp("00:01:05,250")).toBe(65.25);
    expect(parseSubtitleTimestamp("01:02.500")).toBe(62.5);
    expect(parseSubtitleTimestamp("00:00:00.100")).toBe(0.1);
    expect(parseSubtitleTimestamp("invalid")).toBeNull();
  });

  it("parses multi-line SRT files with BOM and formatting tags", () => {
    const srt = `\uFEFF1
00:00:01,000 --> 00:00:04,500
<b>မင်္ဂလာပါ</b>
Gaming ချစ်သူတို့ရေ

2
00:00:05,000 --> 00:00:08,200
Team fight စပါပြီ။
`;
    expect(parseSubtitleFileContent(srt)).toEqual([
      { start: 1, end: 4.5, text: "မင်္ဂလာပါ\nGaming ချစ်သူတို့ရေ" },
      { start: 5, end: 8.2, text: "Team fight စပါပြီ။" },
    ]);
  });

  it("parses WEBVTT files and skips NOTE/STYLE header blocks and cue settings", () => {
    const vtt = `WEBVTT - Demo

NOTE This comment should be ignored

STYLE
::cue { color: white; }

00:00.500 --> 00:03.000 align:start position:10%
<c.yellow>First line</c>

00:03.500 --> 00:06.000
Second line
`;
    expect(parseSubtitleFileContent(vtt)).toEqual([
      { start: 0.5, end: 3, text: "First line" },
      { start: 3.5, end: 6, text: "Second line" },
    ]);
  });

  it("creates sequential manual subtitle segments bounded by video duration", () => {
    const first = createManualSubtitleSegment([], 1.25, 10);
    expect(first).toEqual({ start: 1.3, end: 4.3, text: "" });

    const second = createManualSubtitleSegment([first], 0, 5.5);
    expect(second).toEqual({ start: 4.4, end: 5.5, text: "" });
  });
});
