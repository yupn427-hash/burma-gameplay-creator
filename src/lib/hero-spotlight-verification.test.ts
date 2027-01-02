import { describe, expect, it } from "vitest";
import { hasVerifiedSpotlightIdentity } from "./hero-spotlight-verification";

describe("Hero Spotlight identity verification", () => {
  it("uses the individually checked Honor of Kings registry instead of model sources", () => {
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Lian Po", [])).toBe(true);
    expect(hasVerifiedSpotlightIdentity("HoK", "Lian Po", [])).toBe(true);
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "Unlisted Hero", [{ title: "Hero", url: "https://www.honorofkings.com/" }])).toBe(false);
  });

  it("fails closed for any other game and missing hero", () => {
    expect(hasVerifiedSpotlightIdentity("Some Other Game", "Lian Po", [])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Some Other Game", "Hero", [{ title: "Hero", url: "https://example.com/hero" }])).toBe(false);
    expect(hasVerifiedSpotlightIdentity("Honor of Kings", "", [])).toBe(false);
  });
});
