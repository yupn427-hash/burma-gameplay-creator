/**
 * Until artwork can be matched to a curated, game-specific official profile,
 * fail closed and keep generated image candidates out of user-facing results.
 */
export function clearUnverifiedHeroArtwork<T>(value: T): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if ("heroImageUrl" in record) record.heroImageUrl = "";
  for (const key of ["skills", "buildItems"]) {
    if (!Array.isArray(record[key])) continue;
    for (const entry of record[key] as unknown[]) {
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        (entry as Record<string, unknown>).imageUrl = "";
      }
    }
  }
  return value;
}
