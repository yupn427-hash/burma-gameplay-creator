import hokRegistryJson from "@/data/hok-global-lore-registry.json?raw";

export type HokGlobalLoreEntry = {
  id: number;
  name: string;
  aliases: string[];
  url: string;
  verifiedOn?: string;
  officialPageName?: string;
  portraitUrl?: string;
  verification:
    | "official-page-name-checked"
    | "official-page-name-checked-alias"
    | "official-page-checked"
    | "id-name-provided-page-not-individually-verified"
    | "official-page-name-mismatch";
};

type RegistryRow = HokGlobalLoreEntry;

export const HOK_GLOBAL_LORE_REGISTRY = JSON.parse(hokRegistryJson) as RegistryRow[];

// Only link to pages whose displayed hero name matches the registry name or a confirmed alias.
// Mismatched and unchecked records remain stored, but fall back to the official directory.
export function findHokGlobalLoreEntry(heroName: string): HokGlobalLoreEntry | undefined {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const requested = normalize(heroName);
  return HOK_GLOBAL_LORE_REGISTRY.find((entry) =>
    entry.verification.startsWith("official-page-name-checked") &&
    entry.aliases.some((alias) => normalize(alias) === requested),
  );
}
