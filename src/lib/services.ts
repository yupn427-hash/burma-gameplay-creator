/**
 * Service layer: AI requests use secure server functions. Account analytics that
 * require official third-party APIs remain explicitly marked as unavailable.
 */
import type { HeroMatchup } from "./hero-matchup";
import type { HeroBuildItem } from "./hero-build";
import type { HeroPatchHistoryEntry } from "./hero-patch-history";
import { aiContentPackage, aiEditing, aiHomeGameSpotlight } from "./ai.functions";
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };

export type HeroEncyclopediaEntry = {
  game: string; hero: string; heroImageUrl: string; overview: string; role: string; difficulty: string; lore: string;
    loreDetails: { origin: string; earlyLife: string; keyEvents: string[]; relationships: string[]; motivations: string; personality: string; storyArc: string; currentStatus: string; spoilerNote: string };
  skills: { name: string; type: string; effect: string; usage: string; imageUrl: string }[];
  combos: string[]; build: string[]; buildItems: HeroBuildItem[]; counters: string[]; threats: string[];
  matchupDetails: HeroMatchup[];
  strengths: string[]; weaknesses: string[]; patchNote: string;
  patchHistory: HeroPatchHistoryEntry[];
  sources: { title: string; url: string; publishedAt?: string; snippet?: string }[];
};

export type HomeGameSpotlightItem = { game: string; genre: string; hero: string; description: string; imageUrl?: string };
export async function getHomeGameSpotlight(language: "my" | "en" = "my"): Promise<HomeGameSpotlightItem[]> {
  const result = await aiHomeGameSpotlight({ data: { language } });
  return result.items;
}

export async function searchHeroEncyclopedia(game: string, hero: string, language: "my" | "en" = "my", signal?: AbortSignal): Promise<HeroEncyclopediaEntry> {
  need(game.trim(), language === "en" ? "Select a supported game." : "ထောက်ပံ့ထားသော Game ကို ရွေးပါ။");
  need(hero.trim(), language === "en" ? "Enter a hero name." : "Hero / Character အမည် ထည့်ပါ။");
  const params = new URLSearchParams({ game: game.trim(), hero: hero.trim(), language });
  const response = await fetch("/api/hero-data?" + params.toString(), { method: "GET", signal, headers: { Accept: "application/json" } });
  const payload = await response.json() as HeroEncyclopediaEntry | { error?: string };
  if (!response.ok) {
    throw new Error("error" in payload && payload.error ? payload.error : language === "en" ? "Hero data could not be loaded." : "Hero အချက်အလက် ရယူ၍ မရပါ။");
  }
  return normalizeHeroEntry(payload as Partial<HeroEncyclopediaEntry>);
}

const str = (v: unknown): string => typeof v === "string" ? v : "";
const strList = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
export function normalizeHeroEntry(raw: Partial<HeroEncyclopediaEntry> | null | undefined): HeroEncyclopediaEntry {
  const e = (raw ?? {}) as Record<string, unknown>;
  const lore = (e.loreDetails ?? {}) as Record<string, unknown>;
  const skills = Array.isArray(e.skills) ? e.skills.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : [];
  return {
    game: str(e.game), hero: str(e.hero), heroImageUrl: str(e.heroImageUrl), overview: str(e.overview),
    role: str(e.role), difficulty: str(e.difficulty), lore: str(e.lore),
    loreDetails: {
      origin: str(lore.origin), earlyLife: str(lore.earlyLife), keyEvents: strList(lore.keyEvents),
      relationships: strList(lore.relationships), motivations: str(lore.motivations), personality: str(lore.personality),
      storyArc: str(lore.storyArc), currentStatus: str(lore.currentStatus), spoilerNote: str(lore.spoilerNote),
    },
    skills: skills.map((x) => ({ name: str(x.name), type: str(x.type), effect: str(x.effect), usage: str(x.usage), imageUrl: str(x.imageUrl) })),
    combos: strList(e.combos), build: strList(e.build),
    buildItems: Array.isArray(e.buildItems) ? e.buildItems as HeroBuildItem[] : [],
    counters: strList(e.counters), threats: strList(e.threats),
    matchupDetails: Array.isArray(e.matchupDetails) ? e.matchupDetails as HeroMatchup[] : [],
    strengths: strList(e.strengths), weaknesses: strList(e.weaknesses), patchNote: str(e.patchNote),
    patchHistory: Array.isArray(e.patchHistory) ? e.patchHistory as HeroPatchHistoryEntry[] : [],
    sources: Array.isArray(e.sources) ? e.sources as HeroEncyclopediaEntry["sources"] : [],
  };
}

export type ContentPlatform = "both" | "tiktok" | "facebook";
export type ContentPackageInput = {
  game: string; topic: string; audience: string; platform: ContentPlatform;
  duration: "15" | "30" | "60" | "90";
  tone: "funny" | "competitive" | "professional" | "friendly";
  language: "my" | "en";
};
export type ContentPackageItem = {
  title: string; titleOptions: string[]; thumbnailTexts: string[]; concept: string; hook: string; audienceFit: string; format: string;
  sequence: string[]; payoff: string; editing: string; script: string; caption: string;
  hashtags: string[]; cta: string; tiktokVersion: string; facebookVersion: string; accuracyNote: string;
};

export async function generateContentPackage(input: ContentPackageInput, signal?: AbortSignal): Promise<ContentPackageItem[]> {
  need(input.game.trim(), input.language === "en" ? "Enter a game name." : "ဂိမ်းအမည် ထည့်ပါ။");
  need(input.topic.trim(), input.language === "en" ? "Describe the content topic." : "Content အကြောင်းအရာ ထည့်ပါ။");
  return (await aiContentPackage({ data: {
    ...input, game: input.game.trim(), topic: input.topic.trim(), audience: input.audience.trim() || "Gaming viewers",
  }, ...(signal ? { signal } : {}) })).items;
}

export type EditingExchange = { question: string; answer: string };
export async function askEditing(q: string, history: EditingExchange[] = [], language: "my" | "en" = "my", signal?: AbortSignal) {
  need(q.trim(), "မေးခွန်း ရေးပါ");
  return aiEditing({ data: { q, history: history.slice(-10), language }, ...(signal ? { signal } : {}) });
}

async function currentUserId() {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("သိမ်းရန် အကောင့်ဝင်ပါ");
  return { supabase, uid: data.user.id };
}

/** Stores other generated AI outputs in the existing content_ideas table. */
export async function saveGeneratedResult(source: string, title: string, content: string, signal?: AbortSignal) {
  need(source.trim() && title.trim() && content.trim(), "သိမ်းရန် ရလဒ် မရှိပါ");
  const { supabase, uid } = await currentUserId();
  const game = `AI_RESULT|${source.trim()}|${title.trim()}`;
  let query = supabase.from("content_ideas").insert({ user_id: uid, game, idea: content.trim() });
  if (signal) query = query.abortSignal(signal);
  const { error } = await query;
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return true;
}

