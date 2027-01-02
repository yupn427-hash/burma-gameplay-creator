import type { HeroEncyclopediaEntry } from "./services";
import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";
import { requireSupportedHeroGame } from "./hero-game-support";

type HokSkill = { slot?: string; name?: string; description?: string; icon?: string; cooldown?: string };
type HokBuildItem = { slot?: number; name?: string; icon?: string; description?: string };
type HokHero = {
  slug?: string; name: string; role?: string; roles?: string; lane?: string;
  difficulty?: string; tier?: string; winRate?: number; pickRate?: number; banRate?: number;
  avatar?: string; heroCover?: string; tencentId?: number; dataUpdated?: string;
  skills?: HokSkill[]; build?: HokBuildItem[]; arcana?: string[]; spells?: string[];
  counters?: string[]; counteredBy?: string[];
  patchHistory?: Array<{ seasonName?: string; publishedAt?: string; tag?: string; change?: string; detail?: string }>;
};
type DataLanguage = "my" | "en";

// Honor of Kings Global hero data (skills, builds, counters, ratings)
// aggregated from Camp HOK. The official Global hero pages only carry
// lore/skin galleries, so this public JSON is the structured source.
const HOK_API = "https://hokmeta.com/api/heroes.json";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function safeUrl(value: unknown): string {
  const candidate = text(value);
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : "";
  } catch {
    return "";
  }
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}


async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    if (response.status === 404) throw new Error("ဒီ Hero ကို Data Source မှာ မတွေ့ပါ။ အမည်စာလုံးပေါင်းကို စစ်ဆေးပါ။");
    if (response.status === 429) throw new Error("Game Data Source က Request များနေပါတယ်။ ခဏစောင့်ပြီး ပြန်ရှာပါ။");
    throw new Error("Game Data Source ချိတ်ဆက်မှု မအောင်မြင်ပါ။ ခဏနောက်မှ ပြန်ကြိုးစားပါ။");
  }
  return await response.json() as T;
}

// Module-level cache: Worker isolates are reused across requests, so static
// hero data should not be refetched (and re-rate-limited) on every search.
const jsonCache = new Map<string, { expiresAt: number; value: unknown }>();
const STATIC_TTL_MS = 6 * 60 * 60 * 1000;

export function clearHeroDataCacheForTests(): void {
  jsonCache.clear();
}

export type HeroDataSnapshotStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

async function fetchJsonCached<T>(url: string, signal: AbortSignal, ttlMs = STATIC_TTL_MS, snapshot?: { store?: HeroDataSnapshotStore | undefined; key: string }): Promise<T> {
  const cached = jsonCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;
  try {
    const value = await fetchJson<T>(url, signal);
    jsonCache.set(url, { expiresAt: Date.now() + ttlMs, value });
    if (snapshot?.store) {
      // Last-good snapshot so an upstream outage does not empty a whole game.
      void snapshot.store.put(snapshot.key, JSON.stringify(value), { expirationTtl: 60 * 60 * 24 * 30 }).catch(() => undefined);
    }
    return value;
  } catch (error) {
    if (signal.aborted || !snapshot?.store) throw error;
    const raw = await snapshot.store.get(snapshot.key).catch(() => null);
    if (!raw) throw error;
    const value = JSON.parse(raw) as T;
    jsonCache.set(url, { expiresAt: Date.now() + 15 * 60 * 1000, value });
    return value;
  }
}


function unavailable(language: DataLanguage): string {
  return language === "my" ? "ဒီ Data Source မှာ မပါဝင်ပါ။" : "Not provided by this data source.";
}

function emptyLore(language: DataLanguage) {
  const notProvided = unavailable(language);
  return {
    origin: notProvided,
    earlyLife: notProvided,
    keyEvents: [] as string[],
    relationships: [] as string[],
    motivations: notProvided,
    personality: notProvided,
    storyArc: notProvided,
    currentStatus: notProvided,
    spoilerNote: language === "my" ? "ဒီ Data Source မှာ Lore အချက်အလက် မပါဝင်ပါ။" : "Lore details are not included in this data source.",
  };
}

function makeBaseEntry(game: string, hero: string, language: DataLanguage): HeroEncyclopediaEntry {
  const notProvided = unavailable(language);
  return {
    game, hero, heroImageUrl: "", overview: notProvided, role: notProvided, difficulty: notProvided,
    lore: notProvided, loreDetails: emptyLore(language), skills: [], combos: [], build: [], buildItems: [],
    counters: [], threats: [], matchupDetails: [], strengths: [], weaknesses: [],
    patchNote: language === "my" ? "လက်ရှိ Patch အချက်အလက်ကို ဒီ Data Source က မပေးထားပါ။" : "Current patch details are not provided by this data source.",
    patchHistory: [], sources: [],
  };
}

function source(title: string, url: string) {
  return { title, url };
}

const HOK_ROLE_MY: Record<string, string> = {
  Mage: "Mage (မှော်ပညာရှင်)", Marksman: "Marksman (အဝေးပစ်)", Fighter: "Fighter (အနီးကပ်တိုက်ခိုက်သူ)",
  Assassin: "Assassin (လုပ်ကြံသူ)", Tank: "Tank (အကာအကွယ်)", Support: "Support (အထောက်အကူ)",
};
const HOK_LANE_MY: Record<string, string> = {
  "Clash Lane": "Clash Lane (အပေါ်လမ်း)", Jungling: "Jungling (တောလမ်း)", "Mid Lane": "Mid Lane (အလယ်လမ်း)",
  "Farm Lane": "Farm Lane (အောက်လမ်း)", Roaming: "Roaming (လှည့်လည်အထောက်အကူ)",
};
const HOK_SLOT_MY: Record<string, string> = {
  passive: "Passive (အလိုအလျောက်)", skill1: "Skill 1", skill2: "Skill 2", skill3: "Skill 3", ultimate: "Ultimate (အဆုံးသတ် Skill)",
};

function localizeHokList(value: string, map: Record<string, string>, language: DataLanguage): string {
  if (language === "en") return value;
  return value.split(",").map((part) => map[part.trim()] ?? part.trim()).join(", ");
}

async function hokEntry(heroQuery: string, language: DataLanguage, signal: AbortSignal, snapshotStore?: HeroDataSnapshotStore): Promise<HeroEncyclopediaEntry> {
  const registryEntry = findHokGlobalLoreEntry(heroQuery);
  let hero: HokHero | undefined;
  try {
    const heroes = await fetchJsonCached<HokHero[]>(HOK_API, signal, STATIC_TTL_MS, { store: snapshotStore, key: "hero-data:snapshot:hok-heroes:v1" });
    const query = normalize(heroQuery);
    hero = heroes.find((item) =>
      (registryEntry && item.tencentId === registryEntry.id) ||
      normalize(item.name) === query ||
      normalize(item.slug ?? "") === query,
    );
    if (!hero && !registryEntry) {
      const candidates = heroes.filter((item) => normalize(item.name).includes(query)).slice(0, 5);
      throw new Error(candidates.length
        ? (language === "my" ? "Hero အမည်အပြည့်အစုံ ရွေးထည့်ပါ။ တွေ့ရှိနိုင်သောအမည်များ - " : "Enter the full hero name. Possible matches: ") + candidates.map((item) => item.name).join(", ")
        : (language === "my"
          ? "ဒီ Hero ကို Honor of Kings Global မှာ မတွေ့ပါ။ အမည်အပြည့်အစုံနဲ့ ပြန်ရှာပါ။"
          : "This hero was not found in Honor of Kings Global. Search using the full official name."));
    }
  } catch (error) {
    if (signal.aborted || !registryEntry) throw error;
    // Structured data unavailable: fall through to the verified registry entry.
  }

  const name = hero?.name ?? registryEntry!.name;
  const entry = makeBaseEntry("Honor of Kings", name, language);
  if (registryEntry) {
    entry.sources.push(source("Honor of Kings Global — Official Hero Profile", registryEntry.url));
  }
  if (!hero) {
    entry.heroImageUrl = safeUrl(registryEntry?.portraitUrl);
    entry.overview = language === "my"
      ? "Honor of Kings Global Official Hero Registry မှ အမည်နဲ့ ID ကို အတည်ပြုထားသည်။ Skill နဲ့ Build အချက်အလက်ကို ယခုအချိန်တွင် ရယူ၍ မရသေးပါ။"
      : "Hero name and ID are matched against the Honor of Kings Global official registry. Skill and build data could not be retrieved right now.";
    entry.patchNote = language === "my"
      ? "Official Global Profile Link ကို အတည်ပြုထားသည်။"
      : "The official Global profile link is verified.";
    return entry;
  }

  const my = language === "my";
  entry.heroImageUrl = safeUrl(hero.heroCover) || safeUrl(hero.avatar);
  const roles = localizeHokList(text(hero.roles) || text(hero.role), HOK_ROLE_MY, language);
  const lane = my ? (HOK_LANE_MY[text(hero.lane)] ?? text(hero.lane)) : text(hero.lane);
  entry.role = [roles, lane].filter(Boolean).join(" · ") || unavailable(language);
  entry.difficulty = my
    ? (hero.difficulty === "Easy" ? "လွယ်ကူ (Easy)" : hero.difficulty === "Medium" ? "အလယ်အလတ် (Medium)" : text(hero.difficulty) || unavailable(language))
    : text(hero.difficulty) || unavailable(language);
  const stats = [
    hero.tier ? (my ? "Tier " + hero.tier : "Tier " + hero.tier) : "",
    typeof hero.winRate === "number" ? (my ? "နိုင်နှုန်း " : "Win rate ") + hero.winRate.toFixed(2) + "%" : "",
    typeof hero.pickRate === "number" ? (my ? "ရွေးနှုန်း " : "Pick rate ") + hero.pickRate.toFixed(2) + "%" : "",
    typeof hero.banRate === "number" ? (my ? "Ban နှုန်း " : "Ban rate ") + hero.banRate.toFixed(2) + "%" : "",
  ].filter(Boolean).join(" · ");
  entry.overview = my
    ? `${name} သည် Honor of Kings Global တွင် ${lane} ၌ ကစားသော ${roles} Hero ဖြစ်သည်။${stats ? " " + stats + " (Camp HOK အချက်အလက်)။" : ""}`
    : `${name} is a ${roles} hero played in ${lane} on Honor of Kings Global.${stats ? " " + stats + " (Camp HOK data)." : ""}`;

  entry.skills = (hero.skills ?? []).flatMap((skill) => {
    const skillName = text(skill.name);
    const effect = text(skill.description);
    if (!skillName || !effect) return [];
    const slot = text(skill.slot);
    return [{
      name: skillName,
      type: my ? (HOK_SLOT_MY[slot] ?? slot) : slot === "passive" ? "Passive" : slot === "ultimate" ? "Ultimate" : slot.replace("skill", "Skill "),
      effect,
      usage: skill.cooldown ? (my ? "Cooldown: " : "Cooldown: ") + skill.cooldown : "",
      imageUrl: safeUrl(skill.icon),
    }];
  });

  entry.buildItems = (hero.build ?? []).slice(0, 6).flatMap((item, index) => {
    const itemName = text(item.name);
    if (!itemName) return [];
    return [{
      name: itemName,
      imageUrl: safeUrl(item.icon),
      reason: text(item.description),
      phase: "core" as const,
      priority: index + 1,
      alternatives: [],
    }];
  });
  entry.build = entry.buildItems.map((item) => item.name);

  entry.counters = stringList(hero.counters);
  entry.threats = stringList(hero.counteredBy);
  const counterUrl = "https://hokmeta.com/hero/" + encodeURIComponent(text(hero.slug) || normalize(name).replace(/ /g, "-")) + "/";
  entry.matchupDetails = [
    ...entry.counters.map((opponentHero) => ({
      opponentHero, matchup: "favorable" as const, phase: "unknown" as const,
      reason: my ? "Camp HOK အချက်အလက်အရ အားသာသော Matchup ဖြစ်သည်။ အာမခံချက် မဟုတ်ပါ။" : "Favorable matchup in Camp HOK data. Not a guarantee.",
      evidenceUrls: [counterUrl], evidenceLevel: "secondary" as const,
    })),
    ...entry.threats.map((opponentHero) => ({
      opponentHero, matchup: "unfavorable" as const, phase: "unknown" as const,
      reason: my ? "Camp HOK အချက်အလက်အရ အားနည်းသော Matchup ဖြစ်သည်။ အာမခံချက် မဟုတ်ပါ။" : "Unfavorable matchup in Camp HOK data. Not a guarantee.",
      evidenceUrls: [counterUrl], evidenceLevel: "secondary" as const,
    })),
  ];

  entry.combos = [
    ...(hero.arcana?.length ? [(my ? "Arcana: " : "Arcana: ") + hero.arcana.join(", ")] : []),
    ...(hero.spells?.length ? [(my ? "Summoner Spell: " : "Summoner spell: ") + hero.spells.join(", ")] : []),
  ];
  entry.strengths = stats ? [stats] : [];
  entry.patchHistory = (hero.patchHistory ?? []).slice(0, 5).flatMap((patch) => {
    const version = text(patch.seasonName);
    const publishedAt = text(patch.publishedAt);
    if (!version || !publishedAt) return [];
    return [{
      patchVersion: version, publishedAt, sourceUrl: counterUrl,
      summary: [text(patch.tag), text(patch.change)].filter(Boolean).join(": "),
      sourceTitle: "HOKMeta — Honor of Kings Global Hero Data",
    }];
  });
  entry.patchNote = my
    ? "Camp HOK (HOKMeta မှတစ်ဆင့်) အချက်အလက်ကို အခြေခံထားသည်" + (hero.dataUpdated ? "၊ နောက်ဆုံး Update: " + hero.dataUpdated : "") + "။ Skill အမည်နှင့် ရှင်းလင်းချက်များသည် Official English အတိုင်း ဖြစ်သည်။"
    : "Based on Camp HOK data via HOKMeta" + (hero.dataUpdated ? ", last updated " + hero.dataUpdated : "") + ".";
  entry.sources.push(
    source("HOKMeta — Honor of Kings Global Hero Data", counterUrl),
    source("HOKMeta Public JSON", HOK_API),
  );
  return entry;
}


export async function getCodeBasedHeroEntry(
  gameName: string,
  heroName: string,
  language: DataLanguage,
  signal: AbortSignal,
  snapshotStore?: HeroDataSnapshotStore,
): Promise<HeroEncyclopediaEntry> {
  const game = requireSupportedHeroGame(gameName);
  const hero = heroName.trim();
  if (!hero) throw new Error(language === "my" ? "Hero အမည် ထည့်ပါ။" : "Enter a hero name.");
  return hokEntry(hero, language, signal, snapshotStore);
}
