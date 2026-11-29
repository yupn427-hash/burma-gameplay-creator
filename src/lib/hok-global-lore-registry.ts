import hokRegistryJson from "@/data/hok-global-lore-registry.json?raw";

export type HokGlobalLoreEntry = {
  id: number;
  name: string;
  aliases: string[];
  url: string;
  verifiedOn: string;
  verification: "official-page-checked";
};

type RegistryRow = HokGlobalLoreEntry;

export const HOK_GLOBAL_LORE_REGISTRY = JSON.parse(hokRegistryJson) as RegistryRow[];

// Only exact aliases are matched. Unknown heroes fall back to the official Global directory.
export function findHokGlobalLoreEntry(heroName: string): HokGlobalLoreEntry | undefined {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const requested = normalize(heroName);
  return HOK_GLOBAL_LORE_REGISTRY.find((entry) =>
    entry.aliases.some((alias) => normalize(alias) === requested),
  );
}
