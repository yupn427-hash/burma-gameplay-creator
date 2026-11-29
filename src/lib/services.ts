/**
 * Service layer: AI requests use secure server functions. Account analytics that
 * require official third-party APIs remain explicitly marked as unavailable.
 */
import { aiIdeas, aiCaption, aiEditing, aiGrowth, aiTikTok, aiTikTokConnected, aiHeroEncyclopedia, aiGamingGrowthPlan } from "./ai.functions";
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };


export type HeroEncyclopediaEntry = {
  game: string; hero: string; heroImageUrl: string; overview: string; role: string; difficulty: string; lore: string;
  skills: { name: string; type: string; effect: string; usage: string; imageUrl: string }[];
  combos: string[]; build: string[]; buildItems: { name: string; imageUrl: string; reason: string }[]; counters: string[]; threats: string[];
  strengths: string[]; weaknesses: string[]; patchNote: string;
  sources: { title: string; url: string }[];
};

export async function searchHeroEncyclopedia(game: string, hero: string, language: "my" | "en" = "my"): Promise<HeroEncyclopediaEntry> {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  need(hero.trim(), "Hero / Character အမည် ထည့်ပါ");
  const result = await aiHeroEncyclopedia({ data: { game: game.trim(), hero: hero.trim(), language } });
  // Official square hero portrait from the Honor of Kings global hero page (Xiao Qiao, ID 106).
  // Always prefer this verified portrait over an AI-supplied URL for this known hero.
  if (/honor of kings/i.test(game) && /xiao\s*qiao/i.test(hero)) {
    result.heroImageUrl = "https://world.honorofkings.com/zlkdatasys/ip/hero/en//image/20230217/16766165191362.jpg";
    result.sources = result.sources.filter((source) => source.url !== "https://world.honorofkings.com/zlkdatasys/ip/hero/en/106.html");
    result.sources.unshift({ title: "Honor of Kings Official — Xiao Qiao", url: "https://world.honorofkings.com/zlkdatasys/ip/hero/en/106.html" });
    if (!result.buildItems.length) {
      result.buildItems = [
        { name: "Boots of the Arcane", imageUrl: "", reason: "အစောပိုင်း Mana နှင့် Magic penetration အတွက် အခြေခံဖိနပ်။" },
        { name: "Scepter of Reverberation", imageUrl: "", reason: "Burst damage တိုးစေသော အဓိက Magic item။" },
        { name: "Insatiable Tome", imageUrl: "", reason: "Magic damage နှင့် sustain အတွက်။" },
        { name: "Void Staff", imageUrl: "", reason: "Magic defense မြင့်သော ရန်သူများကို တုံ့ပြန်ရန်။" },
        { name: "Splendor", imageUrl: "", reason: "Assassin သို့မဟုတ် dive ဝင်လာသူများရှိလျှင် ကာကွယ်ရေးအတွက် ထည့်စဉ်းစားရန်။" },
        { name: "Sage's Tome", imageUrl: "", reason: "နောက်ဆုံးပိုင်း Magic damage တိုးမြှင့်ရန်။" },
      ];
    }
  }
  return result;
}

export const integrations = {
  aiText: true,
  tiktokApi: false,
};

export async function generateIdeas(game: string, language: "my" | "en" = "my") {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  return aiIdeas({ data: { game, language } });
}

export async function generateCaption(topic: string, tone: string, language: "my" | "en" = "my") {
  need(topic.trim(), "ဗီဒီယို အကြောင်းအရာ ရေးပါ");
  return aiCaption({ data: { topic, tone, language } });
}

export type EditingExchange = { question: string; answer: string };
export async function askEditing(q: string, history: EditingExchange[] = [], language: "my" | "en" = "my") {
  need(q.trim(), "မေးခွန်း ရေးပါ");
  return aiEditing({ data: { q, history: history.slice(-10), language } });
}

export type TikTokStats = { followers: number; avgViews: number; avgLikes: number; posts: number; avgWatch: number };
export async function analyzeTikTok(handle: string, s: TikTokStats, language: "my" | "en" = "my") {
  need(handle.trim(), "TikTok username သို့မဟုတ် URL ထည့်ပါ");
  need(s.followers > 0 && s.avgViews > 0, "Followers နဲ့ ပျမ်းမျှ Views ကို ထည့်ပါ");
  return aiTikTok({ data: { handle, ...s, language } });
}

export async function growthAdvice(goal: string, language: "my" | "en" = "my") {
  need(goal, "ပန်းတိုင် ရွေးပါ");
  return aiGrowth({ data: { goal, language } });
}

export async function generateGamingGrowthPlan(game: string, goal: string, style: "highlights" | "tutorials" | "funny" | "mixed" = "mixed", language: "my" | "en" = "my") {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  need(goal.trim(), "တိုးတက်ရေး ပန်းတိုင် ရွေးပါ");
  return aiGamingGrowthPlan({ data: { game: game.trim(), goal: goal.trim(), style, language } }).then((result) => result.items);
}

export const demoDashboard = {
  stats: [
    { label: "စုစုပေါင်း ဗီဒီယို", value: "24" },
    { label: "Content အိုင်ဒီယာ", value: "6" },
    { label: "ဒီအပတ် ပို့စ်", value: "5 / 7" },
    { label: "ပျမ်းမျှ Views", value: "3.2K" },
  ],
  recent: [
    { name: "pubg_ranked_0412.mp4", status: "ပြီးပါပြီ" },
    { name: "mlbb_clutch.mp4", status: "ပြီးပါပြီ" },
    { name: "freefire_squad.mp4", status: "စောင့်ဆိုင်းဆဲ" },
  ],
};

async function currentUserId() {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("သိမ်းရန် အကောင့်ဝင်ပါ");
  return { supabase, uid: data.user.id };
}

/** Saves content ideas to the signed-in user's account. */
export async function saveIdeas(game: string, ideas: string[]) {
  need(ideas.length, "သိမ်းရန် အိုင်ဒီယာ မရှိပါ");
  const { supabase, uid } = await currentUserId();
  const { error } = await supabase.from("content_ideas").insert(ideas.map((idea) => ({ user_id: uid, game, idea })));
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return ideas.length;
}

/**
 * Stores other generated AI outputs in the existing content_ideas table.
 * This intentionally avoids requiring a new database table or migration.
 */
export async function saveGeneratedResult(source: string, title: string, content: string) {
  need(source.trim() && title.trim() && content.trim(), "သိမ်းရန် ရလဒ် မရှိပါ");
  const { supabase, uid } = await currentUserId();
  const game = `AI_RESULT|${source.trim()}|${title.trim()}`;
  const { error } = await supabase.from("content_ideas").insert({
    user_id: uid,
    game,
    idea: content.trim(),
  });
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return true;
}

export type ConnectedTikTokAnalysis = {
  profile: { displayName: string; avatarUrl: string | null; verified: boolean };
  stats: { followers: number | null; following: number | null; likes: number | null; videos: number | null };
  source: string;
  fetchedAt: string;
  analysis: { overview: string; tips: string[] };
};

export async function analyzeConnectedTikTok(language: "my" | "en" = "my"): Promise<ConnectedTikTokAnalysis> {
  const response = await fetch("/api/tiktok/analyzer", { cache: "no-store" });
  const result = await response.json() as Omit<ConnectedTikTokAnalysis, "analysis"> & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "TikTok အချက်အလက် ရယူ၍ မရပါ။");
  const { profile, stats } = result;
  if (stats.followers === null || stats.following === null || stats.likes === null || stats.videos === null) {
    throw new Error("TikTok မှ လိုအပ်သော Profile Statistics အားလုံး မရရှိပါ။");
  }
  const analysis = await aiTikTokConnected({ data: {
    displayName: profile.displayName,
    verified: profile.verified,
    followers: stats.followers,
    following: stats.following,
    likes: stats.likes,
    videos: stats.videos,
    language,
  } });
  return { ...result, analysis };
}
