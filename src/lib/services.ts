/**
 * Service layer. Every function here returns SAMPLE (demo) data only.
 * Later: replace each body with a call to a secure server function (createServerFn)
 * that talks to AI / TikTok APIs. Pages import only from this file, so UI stays unchanged.
 */
import { aiIdeas, aiCaption, aiEditing, aiGrowth, aiTikTok, aiGameplay, aiHighlights, aiFinalReview } from "./ai.functions";
const wait = (ms = 1400) => new Promise((r) => setTimeout(r, ms));
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };

export const integrations = {
  aiAnalysis: true,
  aiText: true,
  tiktokApi: false,
};

export type GameplayAnalysis = { game: string; duration: string; scores: { label: string; value: number }[]; notes: string[] };

async function getGeminiVideoUrl(file: File | null) {
  need(file, "ဗီဒီယိုဖိုင် အရင်တင်ပါ");
  const path = await uploadGameplayVideo(file);
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.storage.from("gameplay-videos").createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("AI ခွဲခြမ်းစိတ်ဖြာရန် လုံခြုံသော ဗီဒီယိုလင့်ခ် မရရှိပါ။");
  return data.signedUrl;
}

export async function analyzeGameplay(file: File | null): Promise<GameplayAnalysis> {
  const videoUrl = await getGeminiVideoUrl(file);
  return aiGameplay({ data: { videoUrl } });
}

export type Highlight = { start: string; end: string; title: string; score: number };
export async function findHighlights(file: File | null): Promise<Highlight[]> {
  const videoUrl = await getGeminiVideoUrl(file);
  return aiHighlights({ data: { videoUrl } });
}

export async function reviewFinalVideo(file: File | null) {
  const videoUrl = await getGeminiVideoUrl(file);
  return aiFinalReview({ data: { videoUrl } });
}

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
    { label: "တွေ့ရှိ Highlight", value: "67" },
    { label: "ဒီအပတ် ပို့စ်", value: "5 / 7" },
    { label: "ပျမ်းမျှ Views", value: "3.2K" },
  ],
  recent: [
    { name: "pubg_ranked_0412.mp4", status: "ပြီးပါပြီ" },
    { name: "mlbb_clutch.mp4", status: "ပြီးပါပြီ" },
    { name: "freefire_squad.mp4", status: "စောင့်ဆိုင်းဆဲ" },
  ],
};

/** Uploads a video to the private bucket under the signed-in user's own folder. Keeps original 16:9 file untouched. */
export async function uploadGameplayVideo(file: File) {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("ဗီဒီယို သိမ်းရန် အကောင့်ဝင်ပါ");
  const path = `${u.user.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
  const { error } = await supabase.storage.from("gameplay-videos").upload(path, file, { contentType: file.type });
  if (error) throw new Error("ဗီဒီယို တင်၍ မရပါ: " + error.message);
  return path;
}

async function currentUserId() {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("သိမ်းရန် အကောင့်ဝင်ပါ");
  return { supabase, uid: data.user.id };
}

/** Saves manual highlight timestamps to the signed-in user's account (16:9 kept). */
export async function saveHighlights(clips: { start: number; end: number; label: string }[]) {
  need(clips.length, "သိမ်းရန် Highlight မရှိပါ");
  const { supabase, uid } = await currentUserId();
  const { error } = await supabase.from("saved_highlights").insert(
    clips.map((c) => ({ user_id: uid, start_seconds: c.start, end_seconds: c.end, title: c.label, source: "manual", aspect_ratio: "16:9" })),
  );
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return clips.length;
}

/** Saves content ideas to the signed-in user's account. */
export async function saveIdeas(game: string, ideas: string[]) {
  need(ideas.length, "သိမ်းရန် အိုင်ဒီယာ မရှိပါ");
  const { supabase, uid } = await currentUserId();
  const { error } = await supabase.from("content_ideas").insert(ideas.map((idea) => ({ user_id: uid, game, idea })));
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return ideas.length;
}
