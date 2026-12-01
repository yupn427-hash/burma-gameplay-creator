import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";

/**
 * Spotlight is stricter than free-form encyclopedia generation: only save a hero when
 * a game-specific official profile can be matched to the requested hero.
 */
export function hasVerifiedSpotlightIdentity(gameName: string, heroName: string, sources: { title: string; url: string }[]) {
  const game = gameName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hero = heroName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!hero || !Array.isArray(sources)) return false;
  if (game === "hok" || game.includes("honor of kings")) return Boolean(findHokGlobalLoreEntry(heroName));

  return sources.some(({ url }) => {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const segments = parsed.pathname.split("/").filter(Boolean);
      const last = (segments.at(-1) ?? "").replace(/\\.html?$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (game.includes("dota") && (host === "www.dota2.com" || host === "dota2.com") && ["hero", "heroes"].includes(segments[0]?.toLowerCase() ?? "")) return last === hero;
      if ((game.includes("mobile legends") || game === "mlbb") && host === "play.mobilelegends.com" && segments.some((part, index) => part.toLowerCase() === "lore" && segments[index + 1]?.toLowerCase() === "hero")) return last === hero;
      return false;
    } catch {
      return false;
    }
  });
}
