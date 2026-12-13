import type { SupportedHeroGame } from "./hero-game-support";

export type HeroEvidenceSource = { title: string; url: string };
export type HeroEvidenceLevel = "official" | "secondary" | "invalid";

const OFFICIAL_HOSTS: Record<SupportedHeroGame["id"], readonly string[]> = {
  dota2: ["dota2.com", "www.dota2.com"],
  mlbb: ["mobilelegends.com", "www.mobilelegends.com", "play.mobilelegends.com"],
  hok: ["honorofkings.com", "www.honorofkings.com", "world.honorofkings.com"],
};
const ALL_OFFICIAL_HOSTS = new Set(Object.values(OFFICIAL_HOSTS).flat());

export function classifyHeroEvidenceSource(
  game: SupportedHeroGame,
  source: HeroEvidenceSource,
): HeroEvidenceLevel {
  try {
    const url = new URL(source.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "invalid";
    const host = url.hostname.toLowerCase();
    if (OFFICIAL_HOSTS[game.id].includes(host)) return "official";
    if (ALL_OFFICIAL_HOSTS.has(host)) return "invalid";
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost")) return "invalid";
    return "secondary";
  } catch {
    return "invalid";
  }
}

export function summarizeHeroEvidence(
  game: SupportedHeroGame,
  sources: HeroEvidenceSource[],
): { official: HeroEvidenceSource[]; secondary: HeroEvidenceSource[]; invalidCount: number } {
  const official: HeroEvidenceSource[] = [];
  const secondary: HeroEvidenceSource[] = [];
  let invalidCount = 0;
  const seen = new Set<string>();

  for (const source of sources) {
    const level = classifyHeroEvidenceSource(game, source);
    if (level === "invalid") {
      invalidCount += 1;
      continue;
    }
    const url = new URL(source.url).toString();
    if (seen.has(url)) continue;
    seen.add(url);
    (level === "official" ? official : secondary).push({ title: source.title, url });
  }
  return { official, secondary, invalidCount };
}

export function isPatchEvidenceVerified(
  game: SupportedHeroGame,
  sources: HeroEvidenceSource[],
  publishedAtByUrl: Record<string, string | undefined>,
): boolean {
  return sources.some((source) => {
    if (classifyHeroEvidenceSource(game, source) !== "official") return false;
    const publishedAt = publishedAtByUrl[source.url];
    if (!publishedAt || !/^\d{4}-\d{2}-\d{2}$/.test(publishedAt)) return false;
    const date = new Date(`${publishedAt}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === publishedAt;
  });
}
