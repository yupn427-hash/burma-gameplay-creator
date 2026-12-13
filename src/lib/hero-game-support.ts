export type SupportedHeroGameId = "dota2" | "mlbb" | "hok";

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
    id: "dota2",
    canonicalName: "Dota 2",
    aliases: ["dota 2", "dota2", "dota"],
    edition: "Global",
    officialName: "Valve",
    officialSources: [
      { label: "Official Hero Directory", url: "https://www.dota2.com/heroes" },
      { label: "Official Game Updates", url: "https://www.dota2.com/news" },
    ],
    patchPolicy: "Use the latest dated Valve gameplay update only when its date and patch identity are explicit.",
    gameplaySystems: ["attribute and ability progression", "roles and lanes", "neutral and shop items", "talents", "team objectives"],
  },
  {
    id: "mlbb",
    canonicalName: "Mobile Legends: Bang Bang",
    aliases: ["mobile legends", "mobile legends bang bang", "mobile legends: bang bang", "mlbb"],
    edition: "Global",
    officialName: "MOONTON Games",
    officialSources: [
      { label: "Official Lore Portal", url: "https://play.mobilelegends.com/lore/home" },
      { label: "Official Game Website", url: "https://www.mobilelegends.com/" },
    ],
    patchPolicy: "Use current Global server patch notes only when the patch number and publication date are explicit.",
    gameplaySystems: ["lanes and roles", "battle spells", "emblems", "equipment and item builds", "turtle and lord objectives"],
  },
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
    throw new Error("လက်ရှိ Hero Encyclopedia သည် Dota 2, Mobile Legends: Bang Bang နှင့် Honor of Kings Global ကိုသာ ထောက်ပံ့ပါသည်။");
  }
  return game;
}

export function getHeroGameContext(game: SupportedHeroGame): string {
  return [
    `SUPPORTED GAME: ${game.canonicalName} (${game.edition})`,
    `OFFICIAL PUBLISHER: ${game.officialName}`,
    `PATCH POLICY: ${game.patchPolicy}`,
    `GAME SYSTEMS TO USE ONLY WHEN RELEVANT: ${game.gameplaySystems.join("; ")}.`,
    "This encyclopedia is intentionally restricted to Dota 2, Mobile Legends: Bang Bang Global, and Honor of Kings Global.",
    "Never import heroes, skills, items, role labels, objectives, balance values, or lore from another game or regional edition.",
    "For any current patch claim, require an explicit patch identifier and publication date in retrieved evidence. Otherwise state that current patch data is not verified.",
    "Separate official facts, secondary-source facts, and practical coaching recommendations. A recommendation is not an official fact.",
  ].join("\n");
}

export function isSupportedHeroGame(value: string): boolean {
  return resolveSupportedHeroGame(value) !== undefined;
}
