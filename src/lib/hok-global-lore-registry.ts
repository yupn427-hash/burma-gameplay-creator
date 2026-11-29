export type HokGlobalLoreEntry = {
  id: number;
  name: string;
  aliases: string[];
  verifiedUrl: string;
  verifiedOn: string;
  verification: "official-page-checked";
};

// Only include IDs whose matching name was checked on the official Global HOK page.
// Add new heroes only after checking the page title/name, not from the China-only roster.
export const HOK_GLOBAL_LORE_REGISTRY: HokGlobalLoreEntry[] = [
  { id: 117, name: "Wuyan", aliases: ["Wuyan", "Zhong Wuyan"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/117.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 134, name: "Dharma", aliases: ["Dharma"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/134.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 152, name: "Wang Zhaojun", aliases: ["Wang Zhaojun", "Princess Frost"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/152.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 167, name: "Wukong", aliases: ["Wukong", "Sun Wukong", "Monkey King"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/167.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 169, name: "Hou Yi", aliases: ["Hou Yi", "Houyi", "Solarus"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/169.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 182, name: "Gan & Mo", aliases: ["Gan & Mo", "Gan and Mo", "Gan Mo"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/182.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 187, name: "Donghuang", aliases: ["Donghuang", "Donghuang Taiyi"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/187.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
  { id: 545, name: "Alessio", aliases: ["Alessio"], verifiedUrl: "https://world.honorofkings.com/zlkdatasys/ip/hero/m/en/545.html", verifiedOn: "2026-11-29", verification: "official-page-checked" },
];

export function findHokGlobalLoreEntry(heroName: string): HokGlobalLoreEntry | undefined {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const requested = normalize(heroName);
  return HOK_GLOBAL_LORE_REGISTRY.find((entry) =>
    entry.aliases.some((alias) => normalize(alias) === requested),
  );
}
