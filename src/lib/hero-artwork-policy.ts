/**
 * Remove unverified skill/item artwork and select a hero portrait only from
 * image-search results whose description names the requested hero.
 */
export type HeroImageCandidate = { url: string; description: string; sourceTitle?: string };

function normalizeArtworkText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function selectHeroImageCandidate(
  game: string,
  hero: string,
  candidates: HeroImageCandidate[],
): string {
  if (!normalizeArtworkText(game)) return "";
  const normalizedHero = normalizeArtworkText(hero);
  if (!normalizedHero) return "";
  const heroPhrase = ` ${normalizedHero} `;

  for (const candidate of candidates) {
    if (typeof candidate.url !== "string") continue;
    try {
      const url = new URL(candidate.url);
      if (url.protocol !== "https:" || url.username || url.password) continue;
      const host = url.hostname.toLowerCase();
      if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
        || host.startsWith("127.") || host.startsWith("10.") || host.startsWith("192.168.")
        || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) continue;
      const searchableText = normalizeArtworkText(
        `${candidate.description ?? ""} ${candidate.sourceTitle ?? ""}`,
      );
      if ((` ${searchableText} `).includes(heroPhrase)) return url.toString();
    } catch {
      continue;
    }
  }
  return "";
}

export function attachMatchingHeroImageCandidate<T>(
  value: T,
  candidates: HeroImageCandidate[],
  identity?: { game: string; hero: string },
): T {
  const result = clearUnverifiedHeroArtwork(value);
  if (!result || typeof result !== "object" || Array.isArray(result)) return result;
  const record = result as Record<string, unknown>;
  const game = identity?.game ?? (typeof record['game'] === "string" ? record['game'] : "");
  const hero = identity?.hero ?? (typeof record['hero'] === "string" ? record['hero'] : "");
  if (!game || !hero) return result;
  record['heroImageUrl'] = selectHeroImageCandidate(game, hero, candidates);
  return result;
}

/** Clear all unverified hero, skill, and item image URLs while preserving text. */
export function clearUnverifiedHeroArtwork<T>(value: T): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if ("heroImageUrl" in record) record['heroImageUrl'] = "";
  for (const key of ["skills", "buildItems"]) {
    if (!Array.isArray(record[key])) continue;
    for (const entry of record[key] as unknown[]) {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        (entry as Record<string, unknown>)['imageUrl'] = "";
      }
    }
  }
  return value;
}
