export type SupportedHeroGameId = "hok";

export type SupportedHeroGame = {
  id: SupportedHeroGameId;
  canonicalName: string;
  aliases: readonly string[];
  edition: string;
  officialName: string;
  officialSources: readonly { label: string; url: string }[];
  patchPolicy: string;
  gameplaySystems: readonly string[];
};

export const SUPPORTED_HERO_GAMES: readonly SupportedHeroGame[] = [
  {
    id: "hok",
    canonicalName: "Honor of Kings",
    aliases: ["honor of kings", "honor of king", "hok"],
    edition: "Global",
    officialName: "TiMi Studio Group / Level Infinite",
    officialSources: [
      { label: "Official Global Hero Directory", url: "https://world.honorofkings.com/ipworld/en/m/champion.html" },
      { label: "Official Global Website", url: "https://www.honorofkings.com/global-en/" },
    ],
    patchPolicy: "Use Honor of Kings Global updates only; never mix regional Chinese-server balance data into Global advice.",
    gameplaySystems: ["lanes and roles", "arcana", "equipment and item builds", "battle spells", "overlord and tyrant objectives"],
  },
] as const;

function normalizeGameName(value: string): string {
  return value.toLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g, " ").trim();
}

export function resolveSupportedHeroGame(value: string): SupportedHeroGame | undefined {
  const normalized = normalizeGameName(value);
  if (!normalized) return undefined;
  return SUPPORTED_HERO_GAMES.find((game) =>
    game.aliases.some((alias) => normalizeGameName(alias) === normalized),
  );
}

export function requireSupportedHeroGame(value: string): SupportedHeroGame {
  const game = resolveSupportedHeroGame(value);
  if (!game) {
    throw new Error("လက်ရှိ Hero Encyclopedia သည် Honor of Kings Global ကိုသာ ထောက်ပံ့ပါသည်။");
  }
  return game;
}

export function getHeroGameContext(game: SupportedHeroGame): string {
  return [
    `SUPPORTED GAME: ${game.canonicalName} (${game.edition})`,
    `OFFICIAL PUBLISHER: ${game.officialName}`,
    `PATCH POLICY: ${game.patchPolicy}`,
    `GAME SYSTEMS TO USE ONLY WHEN RELEVANT: ${game.gameplaySystems.join("; ")}.`,
    "This encyclopedia is intentionally restricted to Honor of Kings Global only.",
    "Never import heroes, skills, items, role labels, objectives, balance values, or lore from another game or regional edition.",
    "For any current patch claim, require an explicit patch identifier and publication date in retrieved evidence. Otherwise state that current patch data is not verified.",
    "Separate official facts, secondary-source facts, and practical coaching recommendations. A recommendation is not an official fact.",
  ].join("\n");
}

export function isSupportedHeroGame(value: string): boolean {
  return resolveSupportedHeroGame(value) !== undefined;
}
