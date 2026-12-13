export type HeroBuildPhase = "starting" | "early" | "core" | "late" | "situational";

export type HeroBuildItemCandidate = {
  name: string;
  imageUrl: string;
  reason: string;
  phase: HeroBuildPhase;
  priority: number;
  alternatives: string[];
};

export type HeroBuildItem = HeroBuildItemCandidate;

const VALID_PHASES: readonly HeroBuildPhase[] = ["starting", "early", "core", "late", "situational"];

function safeImageUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? value : "";
  } catch {
    return "";
  }
}

/** Normalize a short, ordered build without assigning hidden strength scores. */
export function sanitizeHeroBuild(items: HeroBuildItemCandidate[]): HeroBuildItem[] {
  const seen = new Set<string>();
  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      const name = item.name.trim();
      const key = name.normalize("NFKC").toLocaleLowerCase();
      if (!name || !item.reason.trim() || seen.has(key) || !VALID_PHASES.includes(item.phase)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6)
    .map(({ item, index }) => ({
      name: item.name.trim().slice(0, 120),
      imageUrl: safeImageUrl(item.imageUrl),
      reason: item.reason.trim().slice(0, 500),
      phase: item.phase,
      priority: Number.isInteger(item.priority) && item.priority >= 1 && item.priority <= 6 ? item.priority : index + 1,
      alternatives: [...new Set(item.alternatives.map((value) => value.trim()).filter(Boolean))].slice(0, 3),
    }))
    .sort((a, b) => a.priority - b.priority)
    .map((item, index) => ({ ...item, priority: index + 1 }));
}
