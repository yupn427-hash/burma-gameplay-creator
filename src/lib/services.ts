/**
 * Service layer: AI requests use secure server functions. Account analytics that
 * require official third-party APIs remain explicitly marked as unavailable.
 */
import type { HeroMatchup } from "./hero-matchup";
import type { HeroBuildItem } from "./hero-build";
import type { HeroPatchHistoryEntry } from "./hero-patch-history";
import { aiIdeas, aiContentPackage, aiCaption, aiEditing, aiGrowth, aiTikTok, aiTikTokConnected, aiGamingGrowthPlan, aiHomeGameSpotlight } from "./ai.functions";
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
  return payload as HeroEncyclopediaEntry;
}

export const integrations = { aiText: true, tiktokApi: false };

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

export type CreatorAgentScriptReview = {
  overall: "ready" | "needs_review" | "not_ready";
  summary: string;
  findings: Array<{
    category: string;
    severity: "error" | "warning" | "suggestion";
    evidence: string;
    explanation: string;
    recommendation: string;
  }>;
};

export type CreatorAgentProject = {
  id: string;
  createdAt: string;
  input: ContentPackageInput;
  planIdeas: string[];
  items: ContentPackageItem[];
  qualityScore: number;
  qualityIssues: Array<{ packageIndex: number; field: string; message: string }>;
  aiReview: CreatorAgentScriptReview | null;
  audioBlob?: Blob;
  thumbnailBlob?: Blob;
  voiceStatus: "generated" | "unavailable" | "skipped";
  voiceMessage: string;
};

export async function saveCreatorAgentCloudProject(project: CreatorAgentProject): Promise<void> {
  const { supabase, uid } = await currentUserId();
  const cloudProject = { ...project, audioBlob: undefined, thumbnailBlob: undefined };
  const game = `AI_RESULT|CREATOR_AGENT|${project.id}`;
  const idea = JSON.stringify(cloudProject);
  const existing = await supabase.from("content_ideas").select("id").eq("user_id", uid).eq("game", game).maybeSingle();
  if (existing.error) throw new Error("Cloud Project ကို စစ်ဆေးမရပါ: " + existing.error.message);
  const result = existing.data
    ? await supabase.from("content_ideas").update({ idea }).eq("user_id", uid).eq("id", existing.data.id)
    : await supabase.from("content_ideas").insert({ user_id: uid, game, idea });
  if (result.error) throw new Error("Cloud Project သိမ်းမရပါ: " + result.error.message);
}

export async function deleteCreatorAgentCloudProject(id: string): Promise<void> {
  const { supabase, uid } = await currentUserId();
  const { error } = await supabase
    .from("content_ideas")
    .delete()
    .eq("user_id", uid)
    .eq("game", `AI_RESULT|CREATOR_AGENT|${id}`);
  if (error) throw new Error("Cloud Project ဖျက်မရပါ: " + error.message);
}

export async function loadCreatorAgentCloudProjects(): Promise<CreatorAgentProject[]> {
  const { supabase, uid } = await currentUserId();
  const rows: Array<{ idea: string }> = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("content_ideas")
      .select("idea")
      .eq("user_id", uid)
      .like("game", "AI_RESULT|CREATOR_AGENT|%")
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Cloud Project History ကို ဖတ်မရပါ: " + error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const projects: CreatorAgentProject[] = [];
  for (const row of rows) {
    try {
      const value: unknown = JSON.parse(row.idea);
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const project = value as CreatorAgentProject;
      if (typeof project.id !== "string" || typeof project.createdAt !== "string" ||
          !project.input || !Array.isArray(project.items) || project.items.length !== 5) continue;
      projects.push({
        ...project,
        aiReview: project.aiReview ?? null,
        audioBlob: undefined,
        thumbnailBlob: undefined,
        voiceStatus: project.voiceStatus === "generated" || project.voiceStatus === "unavailable" ? "unavailable" : "skipped",
        voiceMessage: project.voiceStatus === "generated"
          ? "အသံဖိုင်သည် မူလ Browser ထဲတွင်သာ ရှိပါသည်။"
          : typeof project.voiceMessage === "string" ? project.voiceMessage : "အသံဖိုင် မပါဝင်ပါ။",
      });
    } catch {
      continue;
    }
  }
  return projects;
}

export async function generateContentPackage(input: ContentPackageInput, signal?: AbortSignal, repairNotes?: string, agentMode = false): Promise<ContentPackageItem[]> {
  need(input.game.trim(), input.language === "en" ? "Enter a game name." : "ဂိမ်းအမည် ထည့်ပါ။");
  need(input.topic.trim(), input.language === "en" ? "Describe the content topic." : "Content အကြောင်းအရာ ထည့်ပါ။");
  return (await aiContentPackage({ data: {
    ...input, game: input.game.trim(), topic: input.topic.trim(), audience: input.audience.trim() || "Gaming viewers",
    ...(repairNotes?.trim() ? { repairNotes: repairNotes.trim().slice(0, 1600) } : {}),
    ...(agentMode ? { agentMode: true } : {}),
  }, signal })).items;
}

export async function generateIdeas(game: string, language: "my" | "en" = "my", signal?: AbortSignal) {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  return aiIdeas({ data: { game, language }, signal });
}

export async function generateCaption(topic: string, tone: string, language: "my" | "en" = "my", signal?: AbortSignal) {
  need(topic.trim(), "ဗီဒီယို အကြောင်းအရာ ရေးပါ");
  return aiCaption({ data: { topic, tone, language }, signal });
}

export type EditingExchange = { question: string; answer: string };
export async function askEditing(q: string, history: EditingExchange[] = [], language: "my" | "en" = "my", signal?: AbortSignal) {
  need(q.trim(), "မေးခွန်း ရေးပါ");
  return aiEditing({ data: { q, history: history.slice(-10), language }, signal });
}

export type TikTokStats = { followers: number; avgViews: number; avgLikes: number; posts: number; avgWatch: number };
export async function analyzeTikTok(handle: string, s: TikTokStats, language: "my" | "en" = "my", signal?: AbortSignal) {
  need(handle.trim(), "TikTok username သို့မဟုတ် URL ထည့်ပါ");
  need(s.followers > 0 && s.avgViews > 0, "Followers နဲ့ ပျမ်းမျှ Views ကို ထည့်ပါ");
  return aiTikTok({ data: { handle, ...s, language }, signal });
}

export async function growthAdvice(goal: string, language: "my" | "en" = "my", signal?: AbortSignal) {
  need(goal, "ပန်းတိုင် ရွေးပါ");
  return aiGrowth({ data: { goal, language }, signal });
}

export async function generateGamingGrowthPlan(game: string, goal: string, style: "highlights" | "tutorials" | "funny" | "mixed" = "mixed", language: "my" | "en" = "my", signal?: AbortSignal) {
  need(game.trim(), "ဂိမ်းအမည် ထည့်ပါ");
  need(goal.trim(), "တိုးတက်ရေး ပန်းတိုင် ရွေးပါ");
  return await aiGamingGrowthPlan({ data: { game: game.trim(), goal: goal.trim(), style, language }, signal });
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
export async function saveIdeas(game: string, ideas: string[], signal?: AbortSignal) {
  need(ideas.length, "သိမ်းရန် အိုင်ဒီယာ မရှိပါ");
  const { supabase, uid } = await currentUserId();
  let query = supabase.from("content_ideas").insert(ideas.map((idea) => ({ user_id: uid, game, idea })));
  if (signal) query = query.abortSignal(signal);
  const { error } = await query;
  if (error) throw new Error("သိမ်း၍ မရပါ: " + error.message);
  return ideas.length;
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

export type ConnectedTikTokAnalysis = {
  profile: { displayName: string; avatarUrl: string | null; verified: boolean };
  stats: { followers: number | null; following: number | null; likes: number | null; videos: number | null };
  source: string; fetchedAt: string;
  analysis: { overview: string; tips: string[] };
};

export async function analyzeConnectedTikTok(language: "my" | "en" = "my", signal?: AbortSignal): Promise<ConnectedTikTokAnalysis> {
  const response = await fetch("/api/tiktok/analyzer", { cache: "no-store", signal });
  const result = await response.json() as Omit<ConnectedTikTokAnalysis, "analysis"> & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "TikTok အချက်အလက် ရယူ၍ မရပါ။");
  const { profile, stats } = result;
  if (stats.followers === null || stats.following === null || stats.likes === null || stats.videos === null) {
    throw new Error("TikTok မှ လိုအပ်သော Profile Statistics အားလုံး မရရှိပါ။");
  }
  const analysis = await aiTikTokConnected({ data: {
    displayName: profile.displayName, verified: profile.verified,
    followers: stats.followers, following: stats.following, likes: stats.likes, videos: stats.videos, language,
  }, signal });
  return { ...result, analysis };
}
