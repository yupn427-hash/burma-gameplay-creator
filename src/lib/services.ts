/**
 * Service layer. Every function here returns SAMPLE (demo) data only.
 * Later: replace each body with a call to a secure server function (createServerFn)
 * that talks to AI / TikTok APIs. Pages import only from this file, so UI stays unchanged.
 */
import { aiIdeas, aiCaption, aiEditing, aiGrowth } from "./ai.functions";
const wait = (ms = 1400) => new Promise((r) => setTimeout(r, ms));
const need = (ok: unknown, msg: string) => { if (!ok) throw new Error(msg); };

export const integrations = {
  aiAnalysis: false,
  aiText: true,
  tiktokApi: false,
};

export type GameplayAnalysis = { game: string; duration: string; scores: { label: string; value: number }[]; notes: string[] };
export async function analyzeGameplay(file: File | null): Promise<GameplayAnalysis> {
  need(file, "ဗီဒီယိုဖိုင် အရင်တင်ပါ");
  throw new Error(
    "AI Gameplay Analysis ကို ချိတ်ဆက်ရန် လိုအပ်နေသေးသည်။ နမူနာရလဒ်ကို မပြသပါ။"
  );
}


export type Highlight = { start: string; end: string; title: string; score: number };
export async function findHighlights(file: File | null): Promise<Highlight[]> {
  need(file, "ဗီဒီယိုဖိုင် အရင်တင်ပါ");
  await wait(1800);
  return [
    { start: "02:15", end: "02:42", title: "Headshot ၃ ချက်ဆက်", score: 92 },
    { start: "07:38", end: "08:10", title: "Squad wipe — ၄ ယောက်ရှင်း", score: 96 },
    { start: "10:02", end: "10:25", title: "နောက်ဆုံး စက်ဝိုင်း clutch", score: 88 },
  ];
}

export async function reviewFinalVideo(file: File | null) {
  need(file, "တည်းဖြတ်ပြီး ဗီဒီယို အရင်တင်ပါ");
  await wait(2000);
  return {
    verdict: "minor" as "ready" | "minor" | "major",
    items: [
      { area: "အဖွင့် Hook (ပထမ ၃ စက္ကန့်)", score: 6, note: "စတင်ချိန်မှာ menu screen ပြနေပါတယ် — အက်ရှင်နဲ့ တိုက်ရိုက်စပါ" },
      { area: "အရှိန် (Pacing)", score: 7, note: "အလယ်ပိုင်း ၁၀ စက္ကန့်ခန့် နှေးနေပါတယ်" },
      { area: "ဖြတ်တောက်မှု (Cuts)", score: 8, note: "ဖြတ်တောက်မှု သဘာဝကျပါတယ်" },
      { area: "Transition များ", score: 7, note: "Transition အမျိုးအစား များလွန်းပါတယ် — ၁-၂ မျိုးသာ သုံးပါ" },
      { area: "Effect များ", score: 6, note: "Zoom effect များလွန်းလို့ ဂိမ်းကစားပုံ မမြင်ရပါ" },
      { area: "ဂိမ်းကစားပုံ ရှင်းလင်းမှု", score: 8, note: "16:9 ဘောင်အပြည့် ရှင်းလင်းပါတယ်" },
      { area: "အသံ", score: 5, note: "နောက်ခံ သီချင်းက voice ကို ဖုံးနေပါတယ်" },
      { area: "စာတန်း (Captions)", score: 7, note: "စာလုံးသေးနေပါတယ် — ဖုန်းမှာ ဖတ်ရခက်နိုင်ပါတယ်" },
      { area: "ဘောင်ချမှု (Framing)", score: 9, note: "16:9 ပုံစံ မှန်ကန်ပါတယ်" },
    ],
    priorities: [
      "ပထမ ၃ စက္ကန့်ကို အကောင်းဆုံး kill အခန်းနဲ့ အစားထိုးပါ",
      "နောက်ခံ သီချင်းအသံကို -6dB ခန့် လျှော့ပါ",
      "အလယ်ပိုင်း နှေးတဲ့နေရာ ၁၀ စက္ကန့်ကို ဖြတ်ပါ",
      "စာတန်း အရွယ်အစား ကြီးပါ",
    ],
    retention: "၈-၁၂ စက္ကန့် ကြားမှာ ကြည့်သူ ထွက်သွားနိုင်ခြေ မြင့်ပါတယ်",
  };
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
  await wait();
  const engagement = s.avgViews ? (s.avgLikes / s.avgViews) * 100 : 0;
  return {
    engagement: engagement.toFixed(1),
    reach: ((s.avgViews / s.followers) * 100).toFixed(0),
    tips: [
      engagement < 5 ? "Like rate နည်းနေပါတယ် — ဗီဒီယိုအဆုံးမှာ ခေါ်ဆိုချက် ထည့်ပါ" : "Like rate ကောင်းပါတယ် 👍",
      s.avgWatch < 40 ? "ကြည့်ချိန် ရာခိုင်နှုန်း နည်းပါတယ် — Hook ကို ပိုကောင်းအောင်လုပ်ပါ" : "ကြည့်ချိန် ကောင်းပါတယ်",
      s.posts < 20 ? "ပို့စ် အရေအတွက် နည်းသေးပါတယ် — ပုံမှန် တင်ပါ" : "ပို့စ် အရေအတွက် လုံလောက်ပါတယ်",
    ],
  };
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
