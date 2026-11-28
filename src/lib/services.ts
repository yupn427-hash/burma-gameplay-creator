/**
 * Service layer: AI requests use secure server functions. Account analytics that
 * require official third-party APIs remain explicitly marked as unavailable.
 */
import { aiIdeas, aiCaption, aiEditing, aiGrowth, aiTikTok, aiTikTokConnected } from "./ai.functions";
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };

export const integrations = {
  aiText: true,
  tiktokApi: false,
};

export async function generateIdeas(game: string) {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  return aiIdeas({ data: { game } });
}

export async function generateCaption(topic: string, tone: string) {
  need(topic.trim(), "ဗီဒီယို အကြောင်းအရာ ရေးပါ");
  return aiCaption({ data: { topic, tone } });
}

export type EditingExchange = { question: string; answer: string };
export async function askEditing(q: string, history: EditingExchange[] = []) {
  need(q.trim(), "မေးခွန်း ရေးပါ");
  return aiEditing({ data: { q, history: history.slice(-10) } });
}

export type TikTokStats = { followers: number; avgViews: number; avgLikes: number; posts: number; avgWatch: number };
export async function analyzeTikTok(handle: string, s: TikTokStats) {
  need(handle.trim(), "TikTok username သို့မဟုတ် URL ထည့်ပါ");
  need(s.followers > 0 && s.avgViews > 0, "Followers နဲ့ ပျမ်းမျှ Views ကို ထည့်ပါ");
  return aiTikTok({ data: { handle, ...s } });
}

export async function growthAdvice(goal: string) {
  need(goal, "ပန်းတိုင် ရွေးပါ");
  return aiGrowth({ data: { goal } });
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


export type ConnectedTikTokAnalysis = {
  profile: { displayName: string; avatarUrl: string | null; verified: boolean };
  stats: { followers: number | null; following: number | null; likes: number | null; videos: number | null };
  source: string;
  fetchedAt: string;
  analysis: { overview: string; tips: string[] };
};

export async function analyzeConnectedTikTok(): Promise<ConnectedTikTokAnalysis> {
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
  } });
  return { ...result, analysis };
}

export type SavedResultSource = "captions" | "editing" | "growth" | "tiktok_analyzer" | "planner";
export type SavedResult = {
  id: string;
  source: SavedResultSource | "ideas";
  title: string;
  content: unknown;
  created_at: string;
};

/** Saves a generated result to the signed-in user's private saved-results table. */
export async function saveGeneratedResult(source: SavedResultSource, title: string, content: unknown) {
  const { supabase, uid } = await currentUserId();
  const { error } = await supabase.from("saved_ai_results").insert({
    user_id: uid,
    source,
    title,
    content,
  });
  if (error) throw new Error("မှတ်တမ်း သိမ်း၍ မရပါ: " + error.message);
}

/** Lists only the current user's saved generated results. RLS is enforced by Supabase. */
export async function getSavedResults(): Promise<SavedResult[]> {
  const { supabase } = await currentUserId();
  const { data, error } = await supabase
    .from("saved_ai_results")
    .select("id, source, title, content, created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error("မှတ်တမ်း ဖတ်၍ မရပါ: " + error.message);
  return (data ?? []) as SavedResult[];
}

/** Deletes one saved result belonging to the current user. */
export async function deleteSavedResult(id: string) {
  const { supabase } = await currentUserId();
  const { error } = await supabase.from("saved_ai_results").delete().eq("id", id);
  if (error) throw new Error("မှတ်တမ်း ဖျက်၍ မရပါ: " + error.message);
}
