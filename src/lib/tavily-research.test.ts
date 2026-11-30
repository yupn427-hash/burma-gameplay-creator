import { describe, expect, it } from "vitest";
import { filterFreshTavilyResults, isTavilyTimeSensitiveQuery } from "./tavily-research";

describe("Tavily research freshness", () => {
  const now = Date.parse("2026-11-30T00:00:00.000Z");
  const sources = [
    { title: "Recent patch notes", url: "https://example.com/recent", content: "Recent details", publishedDate: "2026-11-20", score: 0.9 },
    { title: "Old patch notes", url: "https://example.com/old", content: "Old details", publishedDate: "2026-06-01", score: 0.8 },
    { title: "Undated page", url: "https://example.com/undated", content: "No date", publishedDate: null, score: 0.7 },
    { title: "Future page", url: "https://example.com/future", content: "Future date", publishedDate: "2027-01-01", score: 0.6 },
  ];

  it("keeps only sources with valid dates inside the requested freshness window", () => {
    expect(filterFreshTavilyResults(sources, now, 90).map((item) => item.title)).toEqual(["Recent patch notes"]);
  });

  it("recognizes patch-sensitive and current-information searches", () => {
    expect(isTavilyTimeSensitiveQuery("latest MLBB patch notes")).toBe(true);
    expect(isTavilyTimeSensitiveQuery("general creator storytelling tips")).toBe(false);
  });
});
