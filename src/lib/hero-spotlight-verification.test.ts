import { describe, expect, it } from "vitest";
import { hasVerifiedSpotlightIdentity } from "./hero-spotlight-verification";

describe("Hero Spotlight identity verification", () => {
  it("uses the individually checked Honor of Kings registry instead of model sources", () => {
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Lian Po", [])).toBe(true);
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Unlisted Hero", [{ title: "Hero", url: "https://www.honorofkings.com/" }])).toBe(false);
  });

  it("fails closed for removed and unknown games", () => {
    expect(hasVerifiedSpotlightIdentity("Dota 2", "Axe", [{ title: "Axe", url: "https://www.dota2.com/hero/axe" }])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Mobile Legends: Bang Bang", "Claude", [{ title: "Claude", url: "https://play.mobilelegends.com/lore/hero/Claude" }])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Some Other Game", "Hero", [{ title: "Hero", url: "https://example.com/hero" }])).toBe(false);
  });
});
