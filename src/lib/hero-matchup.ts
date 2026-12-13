import type { SupportedHeroGame } from "./hero-game-support";
import type { HeroEvidenceSource } from "./hero-evidence";
import { classifyHeroEvidenceSource } from "./hero-evidence";

export type HeroMatchupType = "favorable" | "unfavorable" | "skill-dependent";
export type HeroMatchupPhase = "early" | "mid" | "late" | "all" | "unknown";
export type HeroMatchupEvidenceLevel = "official" | "secondary" | "unverified";

export type HeroMatchupCandidate = {
  opponentHero: string;
  matchup: HeroMatchupType;
  phase: HeroMatchupPhase;
  reason: string;
  evidenceUrls: string[];
};

export type HeroMatchup = HeroMatchupCandidate & {
  evidenceLevel: HeroMatchupEvidenceLevel;
};

function normalize(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

/**
 * Keep matchup evidence tied to exact URLs returned by the trusted search layer.
 * Model-authored or cross-game links are never accepted as evidence.
 */
export function sanitizeHeroMatchups(
  game: SupportedHeroGame,
  hero: string,
  candidates: HeroMatchupCandidate[],
  trustedSources: HeroEvidenceSource[],
): HeroMatchup[] {
  const allowedSources = new Map(trustedSources.map((source) => [source.url, source]));
  const seen = new Set<string>();
  const matchups: HeroMatchup[] = [];

  for (const candidate of candidates) {
    const opponentHero = candidate.opponentHero.trim();
    const reason = candidate.reason.trim();
    const key = normalize(opponentHero);
    if (!opponentHero || !reason || key === normalize(hero) || seen.has(key)) continue;
    if (!["favorable", "unfavorable", "skill-dependent"].includes(candidate.matchup)) continue;
    if (!["early", "mid", "late", "all", "unknown"].includes(candidate.phase)) continue;

    const evidenceUrls = [...new Set(candidate.evidenceUrls)]
      .filter((url) => {
        const source = allowedSources.get(url);
        return source !== undefined && classifyHeroEvidenceSource(game, source) !== "invalid";
      })
      .slice(0, 3);
    const levels = evidenceUrls.map((url) => classifyHeroEvidenceSource(game, allowedSources.get(url)!));
    const evidenceLevel: HeroMatchupEvidenceLevel = levels.includes("official")
      ? "official"
      : levels.includes("secondary")
        ? "secondary"
        : "unverified";

    seen.add(key);
    matchups.push({
      opponentHero,
      matchup: candidate.matchup,
      phase: candidate.phase,
      reason,
      evidenceUrls,
      evidenceLevel,
    });
    if (matchups.length === 12) break;
  }

  return matchups;
}
