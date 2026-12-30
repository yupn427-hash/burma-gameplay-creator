import { describe, expect, it } from "vitest";
import type { ContentPackageInput, ContentPackageItem } from "@/lib/services";
import { reviewCreatorPackages } from "./creator-agent-quality";

const input: ContentPackageInput = {
  game: "Honor of Kings Global",
  topic: "Shangguan gameplay",
  audience: "မြန်မာ Gaming ပရိသတ်",
  platform: "both",
  duration: "90",
  tone: "competitive",
  language: "my",
};

function makeItem(index: number): ContentPackageItem {
  return {
    title: `Title ${index}`,
    titleOptions: ["A", "B", "C", "D", "E"],
    thumbnailTexts: ["One", "Two", "Three"],
    concept: "Concept",
    hook: "Hook",
    audienceFit: "Audience",
    format: "Tutorial",
    sequence: ["Step 1", "Step 2", "Step 3"],
    payoff: "Payoff",
    editing: "Editing",
    script: `HOOK: ${"မြန်မာစာ".repeat(45)} MAIN CONTENT: ${"ရှင်းပြချက်".repeat(45)} CTA: ${"ကြည့်ရှုပေးပါ".repeat(20)} ${index}`,
    caption: "Caption",
    hashtags: ["#a", "#b", "#c", "#d", "#e", "#f", "#g", "#h"],
    cta: "Comment below",
    tiktokVersion: "TikTok",
    facebookVersion: "Facebook",
    accuracyNote: "",
  };
}

describe("reviewCreatorPackages", () => {
  it("accepts five complete packages with unique scripts and hashtags", () => {
    const report = reviewCreatorPackages(Array.from({ length: 5 }, (_, index) => makeItem(index)), input);
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
    expect(report.issues).toHaveLength(0);
  });

  it("flags missing structure, duplicate hashtags, and repeated scripts", () => {
    const items = Array.from({ length: 5 }, (_, index) => makeItem(index));
    items[1].script = items[0].script;
    items[2].hashtags[1] = items[2].hashtags[0];
    items[3].sequence = ["Only one"];
    const report = reviewCreatorPackages(items, input);
    expect(report.passed).toBe(false);
    expect(report.issues.some((issue) => issue.field === "script")).toBe(true);
    expect(report.issues.some((issue) => issue.field === "hashtags")).toBe(true);
    expect(report.issues.some((issue) => issue.field === "sequence")).toBe(true);
  });

  it("rejects the wrong number of packages", () => {
    const report = reviewCreatorPackages([makeItem(1)], input);
    expect(report.passed).toBe(false);
    expect(report.issues.some((issue) => issue.field === "items")).toBe(true);
  });
});
