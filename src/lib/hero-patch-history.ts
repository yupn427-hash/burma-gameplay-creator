import type { SupportedHeroGame } from "./hero-game-support";
import type { HeroEvidenceSource } from "./hero-evidence";
import { classifyHeroEvidenceSource } from "./hero-evidence";

export type HeroPatchHistoryCandidate = {
  patchVersion: string;
  sourceUrl: string;
};

export type HeroPatchHistoryEntry = {
  patchVersion: string;
  publishedAt: string;
  summary: string;
  sourceTitle: string;
  sourceUrl: string;
};

export type DatedHeroPatchSource = HeroEvidenceSource & {
  publishedAt?: string | undefined;
  snippet?: string | undefined;
};

function validIsoDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function extractVersionToken(value: string): string | undefined {
  return value.match(/\d+(?:\.\d+){1,3}[a-z]?/i)?.[0];
}

/**
 * A patch entry is accepted only when an exact retrieved official source has
 * a valid publication date and its title/snippet contains the same version.
 * The displayed summary is the retrieved excerpt, never model-authored prose.
 */
export function sanitizeHeroPatchHistory(
  game: SupportedHeroGame,
  candidates: HeroPatchHistoryCandidate[],
  trustedSources: DatedHeroPatchSource[],
): HeroPatchHistoryEntry[] {
  const sourceByUrl = new Map(trustedSources.map((source) => [source.url, source]));
  const seen = new Set<string>();
  const result: HeroPatchHistoryEntry[] = [];

  for (const candidate of candidates) {
    const patchVersion = candidate.patchVersion.trim();
    const source = sourceByUrl.get(candidate.sourceUrl);
    if (!patchVersion || !source || classifyHeroEvidenceSource(game, source) !== "official") continue;
    if (!validIsoDate(source.publishedAt)) continue;
    const summary = source.snippet?.trim().slice(0, 700) ?? "";
    if (!summary) continue;
    const versionToken = extractVersionToken(patchVersion);
    if (!versionToken) continue;
    const sourceText = (source.title + " " + summary).toLocaleLowerCase();
    if (!sourceText.includes(versionToken.toLocaleLowerCase())) continue;

    const key = patchVersion.toLocaleLowerCase() + "|" + source.publishedAt;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      patchVersion,
      publishedAt: source.publishedAt,
      summary,
      sourceTitle: source.title,
      sourceUrl: source.url,
    });
    if (result.length === 8) break;
  }

  return result.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
