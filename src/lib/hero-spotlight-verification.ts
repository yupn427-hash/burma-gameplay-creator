import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";

/**
 * Spotlight is stricter than free-form encyclopedia generation: only save a hero when
 * a game-specific official profile can be matched to the requested hero.
 * Honor of Kings Global is the only supported game.
 */
export function hasVerifiedSpotlightIdentity(gameName: string, heroName: string, sources: { title: string; url: string }[]) {
  const game = gameName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hero = heroName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!hero || !Array.isArray(sources)) return false;
  if (game === "hok" || game.includes("honor of kings")) return Boolean(findHokGlobalLoreEntry(heroName));
  return false;
}
