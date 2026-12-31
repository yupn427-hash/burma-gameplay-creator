import type { HeroEncyclopediaEntry } from "./services";
import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";
import { requireSupportedHeroGame } from "./hero-game-support";
import dotaSnapshot from "../data/dota-build-matchup-snapshot.json";

type JsonObject = Record<string, unknown>;
type ApiEnvelope<T> = { data?: T; source?: { name?: string; url?: string; license?: string } };
type DotaHero = { id: number; name: string; localized_name: string; primary_attr: string; attack_type: string; roles: string[] };
type DotaAbility = { dname?: string; desc?: string; lore?: string; img?: string; behavior?: string[] | string };
type DotaItem = { id?: number; dname?: string; img?: string; cost?: number };
type DotaPopularity = Record<string, Record<string, number>>;
type DotaMatchupRow = { hero_id?: number; games_played?: number; wins?: number };
const DOTA_BUNDLED = (dotaSnapshot as { heroes: Record<string, { popularity: DotaPopularity; matchups: DotaMatchupRow[] }> }).heroes;
type MlbbHero = { slug: string; name: string; title?: string | null; roles?: string[]; lanes?: string[]; ratings?: JsonObject; stats?: JsonObject | null; skills?: unknown[]; images?: JsonObject; analysis?: JsonObject | null };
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

const DOTA_API = "https://api.opendota.com/api";
// Static Dota constants are served from the dotaconstants package on a CDN.
// OpenDota rate-limits (429) the shared Cloudflare Worker egress IPs, which
// previously made every Dota 2 lookup fail with "request များနေပါတယ်".
const DOTA_CONSTANTS_CDN = "https://cdn.jsdelivr.net/npm/dotaconstants/build";
const MLBB_API = "https://mlbbdex.com/api/v1";
// Honor of Kings Global hero data (skills, builds, counters, ratings)
// aggregated from Camp HOK. The official Global hero pages only carry
// lore/skin galleries, so this public JSON is the structured source.
const HOK_API = "https://hokmeta.com/api/heroes.json";
const DOTA_CDN = "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react";

function record(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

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

function safeMlbbImage(value: unknown): string {
  const candidate = text(value);
  if (candidate.startsWith("/") && !candidate.startsWith("//")) {
    return safeUrl("https://mlbbdex.com" + candidate);
  }
  return safeUrl(candidate);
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

async function fetchJsonWithFallback<T>(primaryUrl: string, fallbackUrl: string, signal: AbortSignal): Promise<T> {
  try {
    return await fetchJsonCached<T>(primaryUrl, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return fetchJsonCached<T>(fallbackUrl, signal);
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

async function dotaEntry(heroQuery: string, language: DataLanguage, signal: AbortSignal, snapshotStore?: HeroDataSnapshotStore): Promise<HeroEncyclopediaEntry> {
  const [heroesPayload, heroAbilities, abilities, items] = await Promise.all([
    fetchJsonWithFallback<DotaHero[] | Record<string, DotaHero>>(DOTA_CONSTANTS_CDN + "/heroes.json", DOTA_API + "/heroes", signal),
    fetchJsonWithFallback<Record<string, { abilities?: string[] }>>(DOTA_CONSTANTS_CDN + "/hero_abilities.json", DOTA_API + "/constants/hero_abilities", signal),
    fetchJsonWithFallback<Record<string, DotaAbility>>(DOTA_CONSTANTS_CDN + "/abilities.json", DOTA_API + "/constants/abilities", signal),
    fetchJsonWithFallback<Record<string, DotaItem>>(DOTA_CONSTANTS_CDN + "/items.json", DOTA_API + "/constants/items", signal),
  ]);
  const heroes = Array.isArray(heroesPayload) ? heroesPayload : Object.values(heroesPayload);

  const query = normalize(heroQuery);
  const hero = heroes.find((item) => normalize(item.localized_name) === query || normalize(item.name.replace(/^npc_dota_hero_/, "").replace(/_/g, " ")) === query);
  if (!hero) {
    const candidates = heroes.filter((item) => normalize(item.localized_name).includes(query)).slice(0, 5);
    throw new Error(candidates.length
      ? (language === "my" ? "Hero အမည်အပြည့်အစုံ ရွေးထည့်ပါ။ တွေ့ရှိနိုင်သောအမည်များ - " : "Enter the full hero name. Possible matches: ") + candidates.map((item) => item.localized_name).join(", ")
      : "ဒီ Dota 2 Hero ကို OpenDota မှာ မတွေ့ပါ။");
  }

  const heroKey = hero.name;
  const abilityKeys = heroAbilities[heroKey]?.abilities ?? [];
  const skills = abilityKeys
    .filter((key) => key && key !== "generic_hidden" && !key.startsWith("special_bonus"))
    .map((key) => {
      const ability = abilities[key];
      if (!ability) return null;
      const name = text(ability.dname) || key.replace(/_/g, " ");
      const effect = text(ability.desc) || text(ability.lore);
      if (!effect) return null;
      return { name, type: "Ability", effect, usage: text(ability.lore), imageUrl: safeUrl(DOTA_CDN + "/abilities/" + key + ".png") };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  let buildItems: HeroEncyclopediaEntry["buildItems"] = [];
  let matchupDetails: HeroEncyclopediaEntry["matchupDetails"] = [];
  try {
    const popularity = await fetchJsonCached<DotaPopularity>(DOTA_API + "/heroes/" + hero.id + "/itemPopularity", signal, 60 * 60 * 1000, { store: snapshotStore, key: "hero-data:snapshot:dota-items:" + hero.id + ":v1" })
      .catch((error) => { if (signal.aborted) throw error; const bundled = DOTA_BUNDLED[String(hero.id)]?.popularity; if (!bundled) throw error; return bundled; });
    const itemById = new Map<number, { key: string; item: DotaItem }>();
    for (const [key, item] of Object.entries(items)) {
      if (typeof item.id === "number") itemById.set(item.id, { key, item });
    }
    const phases = [
      ["starting", "start_game_items"],
      ["early", "early_game_items"],
      ["core", "mid_game_items"],
      ["late", "late_game_items"],
    ] as const;
    const chosen = phases.flatMap(([phase, field]) =>
      Object.entries(record(popularity[field]))
        .map(([id, count]) => ({ id: Number(id), count: Number(count), phase }))
        .filter((item) => Number.isFinite(item.id) && Number.isFinite(item.count) && item.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, phase === "core" ? 3 : 1),
    ).slice(0, 6);
    buildItems = chosen.flatMap((item, index) => {
      const found = itemById.get(item.id);
      if (!found || !text(found.item.dname)) return [];
      return [{
        name: text(found.item.dname),
        imageUrl: safeUrl(DOTA_CDN + "/items/" + found.key + ".png"),
        reason: (language === "my" ? "OpenDota မှတ်တမ်းတွင် ဝယ်ယူမှု " : "Purchases recorded by OpenDota: ") + item.count,
        phase: item.phase,
        priority: index + 1,
        alternatives: [],
      }];
    });
  } catch (error) {
    if (signal.aborted) throw error;
    // A profile remains useful when the optional purchase sample is unavailable.
  }

  try {
    const matchups = await fetchJsonCached<DotaMatchupRow[]>(DOTA_API + "/heroes/" + hero.id + "/matchups", signal, 60 * 60 * 1000, { store: snapshotStore, key: "hero-data:snapshot:dota-matchups:" + hero.id + ":v1" })
      .catch((error) => { if (signal.aborted) throw error; const bundled = DOTA_BUNDLED[String(hero.id)]?.matchups; if (!bundled) throw error; return bundled; });
    const heroNames = new Map(heroes.map((item) => [item.id, item.localized_name]));
    const ranked = matchups
      .filter((item) => typeof item.hero_id === "number" && item.hero_id !== hero.id && Number(item.games_played) >= 20)
      .map((item) => ({ ...item, rate: Number(item.games_played) > 0 ? Number(item.wins) / Number(item.games_played) : 0 }))
      .sort((a, b) => b.rate - a.rate);
    // Highest win rates = favorable, lowest = threats; keep both ends.
    const selected = ranked.length <= 8 ? ranked : [...ranked.slice(0, 4), ...ranked.slice(-4)];
    matchupDetails = selected
      .flatMap((item) => {
        const name = heroNames.get(item.hero_id!);
        if (!name) return [];
        const games = Number(item.games_played);
        const wins = Number(item.wins);
        const rate = games > 0 ? (wins / games) * 100 : 0;
        return [{
          opponentHero: name,
          matchup: rate >= 52 ? "favorable" as const : rate <= 48 ? "unfavorable" as const : "skill-dependent" as const,
          phase: "unknown" as const,
          reason: (language === "my" ? "OpenDota Match Data: " : "OpenDota match sample: ") + rate.toFixed(1) + "% win rate across " + games + " games for the selected hero. " + (language === "my" ? "ဒါဟာ မှတ်တမ်းအခြေပြု ကိန်းဂဏန်းဖြစ်ပြီး Counter အာမခံချက် မဟုတ်ပါ။" : "This is observational data, not a guaranteed counter."),
          evidenceUrls: [DOTA_API + "/heroes/" + hero.id + "/matchups"],
          evidenceLevel: "secondary" as const,
        }];
      });
  } catch (error) {
    if (signal.aborted) throw error;
    // Matchup data is optional and may be rate-limited independently.
  }

  const entry = makeBaseEntry("Dota 2", hero.localized_name, language);
  entry.heroImageUrl = safeUrl(DOTA_CDN + "/heroes/" + hero.name.replace(/^npc_dota_hero_/, "") + ".png");
  entry.overview = hero.primary_attr.toUpperCase() + " attribute · " + hero.attack_type + " · " + hero.roles.join(", ");
  entry.role = hero.roles.join(", ");
  entry.difficulty = unavailable(language);
  entry.skills = skills;
  entry.buildItems = buildItems;
  entry.matchupDetails = matchupDetails;
  entry.patchNote = language === "my" ? "OpenDota သည် Hero နဲ့ Match Data ကို ပေးထားသော်လည်း လက်ရှိ Patch Version ကို ဒီ API မှာ မပေးထားပါ။" : "OpenDota provides hero and match data, but this API response does not establish the current patch version.";
  entry.sources = [
    source("dotaconstants Hero Data", DOTA_CONSTANTS_CDN + "/heroes.json"),
    source("dotaconstants Hero Abilities", DOTA_CONSTANTS_CDN + "/hero_abilities.json"),
    source("dotaconstants Ability Data", DOTA_CONSTANTS_CDN + "/abilities.json"),
    source("dotaconstants Item Data", DOTA_CONSTANTS_CDN + "/items.json"),
    source("OpenDota Matchups", DOTA_API + "/heroes/" + hero.id + "/matchups"),
  ];
  if (buildItems.length) entry.sources.push(source("OpenDota Item Popularity", DOTA_API + "/heroes/" + hero.id + "/itemPopularity"));
  entry.build = buildItems.map((item) => item.name);
  entry.counters = matchupDetails.filter((item) => item.matchup === "favorable").map((item) => item.opponentHero);
  entry.threats = matchupDetails.filter((item) => item.matchup === "unfavorable").map((item) => item.opponentHero);
  return entry;
}

function unwrap<T>(payload: ApiEnvelope<T> | T): { data: T; source?: ApiEnvelope<T>["source"] } {
  const value = record(payload);
  if ("data" in value) return { data: value['data'] as T, source: value['source'] as ApiEnvelope<T>["source"] };
  return { data: payload as T };
}

function collectBuildRows(value: unknown, path: string[] = []): Array<{ row: JsonObject; path: string[] }> {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      const row = record(item);
      if (Array.isArray(row['items'])) return [{ row, path }];
      return collectBuildRows(item, path);
    });
  }
  const object = record(value);
  return Object.entries(object).flatMap(([key, child]) => collectBuildRows(child, [...path, key]));
}

function collectCounterRows(value: unknown, heroNames: Map<string, string>, language: DataLanguage): Array<{ name: string; matchup: "favorable" | "unfavorable"; reason: string }> {
  const result: Array<{ name: string; matchup: "favorable" | "unfavorable"; reason: string }> = [];
  const visit = (node: unknown, rank: string) => {
    if (Array.isArray(node)) return;
    const object = record(node);
    for (const side of ["strong", "weak"] as const) {
      const rows = object[side];
      if (!Array.isArray(rows)) continue;
      for (const raw of rows) {
        const row = record(raw);
        const slug = text(row['slug']);
        const name = heroNames.get(slug);
        if (!name) continue;
        const advantage = Number(row['advantage']);
        const delta = Number.isFinite(advantage) ? advantage.toFixed(1) : "";
        result.push({
          name,
          matchup: side === "strong" ? "favorable" : "unfavorable",
          reason: (language === "my" ? (side === "strong" ? "တိုင်းတာထားသော အားသာချက်" : "တိုင်းတာထားသော အားနည်းချက်") : (side === "strong" ? "Measured advantage" : "Measured disadvantage")) + (delta ? " " + delta + (language === "my" ? " ရာခိုင်နှုန်းမှတ်" : " percentage points") : "") + (rank ? " (" + rank + ")" : "") + ".",
        });
      }
    }
    for (const [key, child] of Object.entries(object)) {
      if (key !== "strong" && key !== "weak" && child && typeof child === "object") visit(child, key);
    }
  };
  visit(value, "");
  return result.slice(0, 12);
}

async function mlbbEntry(heroQuery: string, language: DataLanguage, signal: AbortSignal, snapshotStore?: HeroDataSnapshotStore): Promise<HeroEncyclopediaEntry> {
  const listPayload = await fetchJsonCached<ApiEnvelope<MlbbHero[]> | MlbbHero[]>(MLBB_API + "/heroes", signal, 60 * 60 * 1000, { store: snapshotStore, key: "hero-data:snapshot:mlbb-heroes:v1" });
  const list = unwrap(listPayload);
  const heroes = Array.isArray(list.data) ? list.data : [];
  const query = normalize(heroQuery);
  const hero = heroes.find((item) => normalize(item.name) === query || normalize(item.slug) === query);
  if (!hero) {
    const candidates = heroes.filter((item) => normalize(item.name).includes(query)).slice(0, 5);
    throw new Error(candidates.length
      ? (language === "my" ? "Hero အမည်အပြည့်အစုံ ရွေးထည့်ပါ။ တွေ့ရှိနိုင်သောအမည်များ - " : "Enter the full hero name. Possible matches: ") + candidates.map((item) => item.name).join(", ")
      : "ဒီ MLBB Global Hero ကို Data Source မှာ မတွေ့ပါ။");
  }

  const [detailPayload, buildsPayload, countersPayload] = await Promise.all([
    fetchJson<ApiEnvelope<MlbbHero> | MlbbHero>(MLBB_API + "/heroes/" + encodeURIComponent(hero.slug), signal),
    fetchJson<unknown>(MLBB_API + "/heroes/" + encodeURIComponent(hero.slug) + "/builds", signal).catch((error) => { if (signal.aborted) throw error; return null; }),
    fetchJson<unknown>(MLBB_API + "/heroes/" + encodeURIComponent(hero.slug) + "/counters", signal).catch((error) => { if (signal.aborted) throw error; return null; }),
  ]);
  const detailResult = unwrap(detailPayload);
  const detail = record(detailResult.data) as MlbbHero;
  const analysis = record(detail.analysis);
  const entry = makeBaseEntry("Mobile Legends: Bang Bang", text(detail.name) || hero.name, language);
  const images = record(detail.images);
  entry.heroImageUrl = safeMlbbImage(images['portrait']) || safeMlbbImage(images['icon']);
  entry.overview = [text(detail.title), stringList(detail.roles).join(", "), stringList(detail.lanes).join(", ")].filter(Boolean).join(" · ") || unavailable(language);
  entry.role = [stringList(detail.roles).join(", "), stringList(detail.lanes).join(", ")].filter(Boolean).join(" · ") || unavailable(language);
  const ratings = record(detail.ratings);
  entry.difficulty = text(ratings['difficulty']) || unavailable(language);

  const rawSkills = Array.isArray(detail.skills) ? detail.skills : [];
  const analysisSkills = Array.isArray(analysis['skills']) ? analysis['skills'] : [];
  const selectedSkills = analysisSkills.length ? analysisSkills : rawSkills;
  entry.skills = selectedSkills.flatMap((raw) => {
    const skill = record(raw);
    const name = text(skill['name']);
    const effect = text(skill['description']);
    if (!name || !effect) return [];
    return [{
      name,
      type: text(skill['type']) || "Ability",
      effect,
      usage: text(skill['usage']),
      imageUrl: safeUrl(skill['imageUrl']) || safeUrl(skill['icon']),
    }];
  });

  const rawBuildRows = collectBuildRows(unwrap(record(buildsPayload) as ApiEnvelope<unknown>).data);
  const rankedBuilds = rawBuildRows
    .map(({ row, path }) => ({ row, path, score: Number(row['pickRate'] ?? row['winRate'] ?? 0) }))
    .sort((a, b) => b.score - a.score);
  const bestBuild = rankedBuilds[0];
  if (bestBuild) {
    const items = stringList(bestBuild.row['items']);
    entry.buildItems = items.slice(0, 6).map((name, index) => ({
      name,
      imageUrl: "",
      reason: (language === "my" ? "အချက်အလက်ရင်းမြစ်မှ တွေ့ရှိသော Build" : "Observed build from the data source") + (bestBuild.path.length ? " · " + bestBuild.path.join(" / ") : ""),
      phase: "core" as const,
      priority: index + 1,
      alternatives: [],
    }));
  } else if (Array.isArray(analysis['builds'])) {
    const candidate = record(analysis['builds'][0]);
    entry.buildItems = stringList(candidate['items']).slice(0, 6).map((name, index) => ({
      name, imageUrl: "", reason: text(candidate['context']) || unavailable(language),
      phase: "core" as const, priority: index + 1, alternatives: [],
    }));
  }
  entry.build = entry.buildItems.map((item) => item.name);

  entry.strengths = stringList(analysis['strengths']);
  entry.weaknesses = stringList(analysis['weaknesses']);
  entry.counters = stringList(analysis['strongAgainst']);
  entry.threats = stringList(analysis['weakAgainst']);
  entry.combos = [];
  const namesBySlug = new Map(heroes.map((item) => [item.slug, item.name]));
  const counterResult = collectCounterRows(unwrap(record(countersPayload) as ApiEnvelope<unknown>).data, namesBySlug, language);
  const counterUrl = MLBB_API + "/heroes/" + encodeURIComponent(hero.slug) + "/counters";
  entry.matchupDetails = counterResult.map((item) => ({
    opponentHero: item.name,
    matchup: item.matchup,
    phase: "unknown",
    reason: item.reason,
    evidenceUrls: [counterUrl],
    evidenceLevel: "secondary",
  }));
  entry.lore = unavailable(language);
  entry.patchNote = language === "my" ? "MLBBDex ရဲ့ အပတ်စဉ် Data Sync ကို အခြေခံထားပါတယ်။ လက်ရှိ Global Patch ကို သီးခြားအတည်ပြုထားခြင်း မဟုတ်ပါ။" : "Based on MLBBDex weekly data sync. This does not independently verify the current Global patch.";
  const dataSource = detailResult.source ?? list.source;
  entry.sources = [
    source("MLBBDex Public API — Hero Profile", MLBB_API + "/heroes/" + encodeURIComponent(hero.slug)),
    source("MLBBDex Public API — Builds", MLBB_API + "/heroes/" + encodeURIComponent(hero.slug) + "/builds"),
    source("MLBBDex Public API — Counters", counterUrl),
  ];
  if (dataSource?.url) entry.sources.push(source((dataSource.name || "Underlying data source") + (dataSource.license ? " (" + dataSource.license + ")" : ""), dataSource.url));
  entry.sources.push(source("MLBBDex API documentation and license", "https://mlbbdex.com/en/api-doc"));
  return entry;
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
  if (game.id === "dota2") return dotaEntry(hero, language, signal, snapshotStore);
  if (game.id === "mlbb") return mlbbEntry(hero, language, signal, snapshotStore);
  return hokEntry(hero, language, signal, snapshotStore);
}
