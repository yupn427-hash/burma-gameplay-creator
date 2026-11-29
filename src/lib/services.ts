/**
 * Service layer: AI requests use secure server functions. Account analytics that
 * require official third-party APIs remain explicitly marked as unavailable.
 */
import { aiIdeas, aiCaption, aiEditing, aiGrowth, aiTikTok, aiTikTokConnected, aiUsage as fetchAiUsage } from "./ai.functions";
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };

async function getAiAccessToken() {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error("AI လုပ်ဆောင်ချက်များကို အသုံးပြုရန် အကောင့်ဝင်ပါ။");
  }
  return data.session.access_token;
}

export async function getAiUsage() {
  const accessToken = await getAiAccessToken();
  return fetchAiUsage({ data: { accessToken } });
}

export const integrations = {
  aiText: true,
  tiktokApi: false,
};

export async function generateIdeas(game: string, language: "my" | "en" = "my") {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  const accessToken = await getAiAccessToken();
  return aiIdeas({ data: { game, language, accessToken } });
}

export async function generateCaption(topic: string, tone: string, language: "my" | "en" = "my") {
  need(topic.trim(), "ဗီဒီယို အကြောင်းအရာ ရေးပါ");
  const accessToken = await getAiAccessToken();
  return aiCaption({ data: { topic, tone, language, accessToken } });
}

export type EditingExchange = { question: string; answer: string };
export async function askEditing(q: string, history: EditingExchange[] = [], language: "my" | "en" = "my") {
  need(q.trim(), "မေးခွန်း ရေးပါ");
  const accessToken = await getAiAccessToken();
  return aiEditing({ data: { q, history: history.slice(-10), language, accessToken } });
}

export type TikTokStats = { followers: number; avgViews: number; avgLikes: number; posts: number; avgWatch: number };
export async function analyzeTikTok(handle: string, s: TikTokStats, language: "my" | "en" = "my") {
  need(handle.trim(), "TikTok username သို့မဟုတ် URL ထည့်ပါ");
  need(s.followers > 0 && s.avgViews > 0, "Followers နဲ့ ပျမ်းမျှ Views ကို ထည့်ပါ");
  const accessToken = await getAiAccessToken();
  return aiTikTok({ data: { handle, ...s, language, accessToken } });
}

export async function growthAdvice(goal: string, language: "my" | "en" = "my") {
  need(goal, "ပန်းတိုင် ရွေးပါ");
  const accessToken = await getAiAccessToken();
  return aiGrowth({ data: { goal, language, accessToken } });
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
  const accessToken = await getAiAccessToken();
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
    accessToken,
  } });
  return { ...result, analysis };
}
