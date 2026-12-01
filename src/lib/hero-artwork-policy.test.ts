import { describe, expect, it } from "vitest";
import { attachMatchingHeroImageCandidate, clearUnverifiedHeroArtwork, selectHeroImageCandidate } from "./hero-artwork-policy";

describe("hero artwork safety policy", () => {
  it("removes unverified hero, skill, and item artwork while preserving text", () => {
    const result = clearUnverifiedHeroArtwork({
      game: "Honor of Kings",
      hero: "Lian Po",
      heroImageUrl: "https://example.com/wrong-hero.jpg",
      skills: [{ name: "Skill 1", imageUrl: "https://example.com/wrong-skill.png" }],
      buildItems: [{ name: "Item 1", imageUrl: "https://example.com/wrong-item.png" }],
    });
    expect(result).toMatchObject({
      game: "Honor of Kings",
      hero: "Lian Po",
      heroImageUrl: "",
      skills: [{ name: "Skill 1", imageUrl: "" }],
      buildItems: [{ name: "Item 1", imageUrl: "" }],
    });
  });


  it("selects a secure image-search result only when its description names the requested hero", () => {
    const candidates = [
      { url: "https://images.example.com/other-hero.jpg", description: "Other Hero portrait in Honor of Kings" },
      { url: "https://images.example.com/lian-po.png", description: "Lian Po hero portrait - Honor of Kings" },
    ];
    expect(selectHeroImageCandidate("Honor of Kings", "Lian Po", candidates))
      .toBe("https://images.example.com/lian-po.png");
    expect(selectHeroImageCandidate("Honor of Kings", "Lian Po", [
      { url: "https://images.example.com/other.jpg", description: "Other Hero portrait" },
      { url: "http://images.example.com/lian-po.jpg", description: "Lian Po portrait" },
    ])).toBe("");
  });

  it("uses a matching portrait candidate while keeping skill and build images text-only", () => {
    const result = attachMatchingHeroImageCandidate({
      game: "Honor of Kings",
      hero: "Lian Po",
      heroImageUrl: "https://untrusted.example/wrong.png",
      skills: [{ name: "Skill 1", imageUrl: "https://untrusted.example/skill.png" }],
      buildItems: [{ name: "Item 1", imageUrl: "https://untrusted.example/item.png" }],
    }, [
      { url: "https://images.example.com/lian-po.png", description: "Lian Po Honor of Kings portrait" },
    ]);
    expect(result).toMatchObject({
      heroImageUrl: "https://images.example.com/lian-po.png",
      skills: [{ name: "Skill 1", imageUrl: "" }],
      buildItems: [{ name: "Item 1", imageUrl: "" }],
    });
  });

  it("safely ignores null, primitive, and array values", () => {
    expect(clearUnverifiedHeroArtwork(null)).toBeNull();
    expect(clearUnverifiedHeroArtwork("hero")).toBe("hero");
    expect(clearUnverifiedHeroArtwork([{ imageUrl: "https://example.com/image.png" }])).toEqual([{ imageUrl: "https://example.com/image.png" }]);
  });
});
