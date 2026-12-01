import { describe, expect, it } from "vitest";
import { hasVerifiedSpotlightIdentity } from "./hero-spotlight-verification";

describe("Hero Spotlight identity verification", () => {
  it("accepts a Dota 2 hero only when the official profile slug matches", () => {
    expect(hasVerifiedSpotlightIdentity("Dota 2", "Axe", [{ title: "Axe", url: "https://www.dota2.com/heroes/axe" }])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Dota 2", "Axe", [{ title: "Axe", url: "https://www.dota2.com/hero/axe" }])).toBe(true);
  });

  it("rejects unofficial domains even when the path looks valid", () => {
    expect(hasVerifiedSpotlightIdentity("Dota 2", "Axe", [{ title: "Axe", url: "https://dota2.com.attacker.example/heroes/axe" }])).toBe(false);
  });

  it("accepts MLBB only from the official lore hero page with an exact slug", () => {
    expect(hasVerifiedSpotlightIdentity("Mobile Legends: Bang Bang", "Claude", [{ title: "Claude", url: "https://play.mobilelegends.com/lore/hero/Claude" }])).toBe(true);
    expect(hasVerifiedSpotlightIdentity("MLBB", "Layla", [{ title: "Claude", url: "https://play.mobilelegends.com/lore/hero/Claude" }])).toBe(false);
  });

  it("uses the individually checked Honor of Kings registry instead of model sources", () => {
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Lian Po", [])).toBe(true);
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Unlisted Hero", [{ title: "Hero", url: "https://www.honorofkings.com/" }])).toBe(false);
  });

  it("fails closed for unknown games and missing evidence", () => {
    expect(hasVerifiedSpotlightIdentity("Some Other Game", "Hero", [{ title: "Hero", url: "https://example.com/hero" }])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Dota 2", "Axe", [])).toBe(false);
  });
});
