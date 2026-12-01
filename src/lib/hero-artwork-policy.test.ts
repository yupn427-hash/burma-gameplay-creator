import { describe, expect, it } from "vitest";
import { clearUnverifiedHeroArtwork } from "./hero-artwork-policy";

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

  it("safely ignores null, primitive, and array values", () => {
    expect(clearUnverifiedHeroArtwork(null)).toBeNull();
    expect(clearUnverifiedHeroArtwork("hero")).toBe("hero");
    expect(clearUnverifiedHeroArtwork([{ imageUrl: "https://example.com/image.png" }])).toEqual([{ imageUrl: "https://example.com/image.png" }]);
  });
});
