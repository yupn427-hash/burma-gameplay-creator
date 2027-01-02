import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";
import { resolveSupportedHeroGame } from "./hero-game-support";

/**
 * Spotlight is stricter than free-form encyclopedia generation: only save a hero when
 * the individually checked Honor of Kings Global registry matches the requested hero.
 * Model-supplied sources never establish identity on their own.
 */
export function hasVerifiedSpotlightIdentity(gameName: string, heroName: string, sources: { title: string; url: string }[]) {
  void sources;
  if (!heroName.trim() || !resolveSupportedHeroGame(gameName)) return false;
  return Boolean(findHokGlobalLoreEntry(heroName));
}
