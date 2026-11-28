import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { askJson, analyzeVideoWithGemini, schemas } from "./ai.server";

const s = (max = 2000) => z.string().trim().min(1).max(max);
const historySchema = z.array(z.object({ question: s(1000), answer: s(6000) })).max(10).optional();

export const aiIdeas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ game: s(100) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `ဂိမ်း: ${data.game}
Create exactly 6 high-quality gameplay video ideas for a gaming creator in Myanmar. Each idea must include a specific 1-2 second hook, the gameplay moment to record, an ending payoff/twist, and a practical editing or on-screen text suggestion. Make all six concepts distinct (skill showcase, funny moment, challenge, tutorial, clutch, audience choice). Do not invent unverified game mechanics, modes, characters, or features. Keep ideas realistic for beginner creators.
Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must have the same meaning and useful detail. Keep game names, app menu labels, technical terms, and hashtags in their standard form. Never omit either language.`,
    "ideas",
    schemas.list
  )).items);

export const aiCaption = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ topic: s(500), tone: s(30) }).parse(d))
  .handler(async ({ data }) => askJson<{ captions: string[]; hashtags: string[] }>(
    `Video အကြောင်းအရာ: "${data.topic}"
လိုချင်သော tone: ${data.tone}
Create exactly 3 distinct captions: (1) a natural scroll-stopping hook, (2) a funny/lighthearted caption matching the supplied gameplay, and (3) a specific question or CTA that encourages genuine comments. Keep them concise and suitable for the requested tone. Never invent kills, wins, ranks, characters, or events absent from the topic. Use few relevant emojis. Provide exactly 8 relevant Burmese/English hashtags beginning with #. For every caption, include a complete English version followed by an equivalent Burmese version. Hashtags are shared and need not be translated.
Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must have the same meaning and useful detail. Keep game names, app menu labels, technical terms, and hashtags in their standard form. Never omit either language.`,
    "caption",
    schemas.caption
  ));

export const aiEditing = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ q: s(), history: historySchema }).parse(d))
  .handler(async ({ data }) => {
    const context = (data.history ?? []).slice(-10).map((item, index) => ({
      turn: index + 1,
      user_question: item.question,
      assistant_answer: item.answer,
    }));
    return (await askJson<{ answer: string }>(
      `သင်သည် မြန်မာ gaming creator ၏ editing နည်းပြဖြစ်သည်။
ယခင်မေး/ဖြေမှတ်တမ်း (မရှိပါက []): ${JSON.stringify(context)}
ယခုမေးခွန်း: "${data.q}"

Use relevant prior context for follow-up questions; ignore unrelated history for a new topic. Correct earlier mistakes without defensiveness. Answer the exact question first. When useful, give numbered beginner-friendly steps with accurate settings, durations, transitions, sounds, text, and effects. Explain why recommendations help. Do not invent app menus or settings; note when details vary by version. Ask only for essential missing information. Preserve 16:9 landscape; never crop or convert to 9:16. Write a complete English section first and an equally complete, semantically equivalent မြန်မာဘာသာ section second. Use natural language, not literal translation. Keep app names, menu labels, and technical terms standard.
Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must have the same meaning and useful detail. Keep game names, app menu labels, technical terms, and hashtags in their standard form. Never omit either language.`,
      "answer",
      schemas.answer
    )).answer;
  });

export const aiTikTok = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    handle: s(100),
    followers: z.number().int().min(1).max(1000000000),
    avgViews: z.number().int().min(1).max(1000000000),
    avgLikes: z.number().int().min(0).max(1000000000),
    posts: z.number().int().min(0).max(10000000),
    avgWatch: z.number().min(0).max(100),
  }).parse(d))
  .handler(async ({ data }) => (await askJson<{ engagement: string; reach: string; tips: string[] }>(
    `TikTok creator stats (user-entered; do not claim to have fetched account data):
Username: ${data.handle}
Followers: ${data.followers}
Average views: ${data.avgViews}
Average likes: ${data.avgLikes}
Total posts: ${data.posts}
Average watch percentage: ${data.avgWatch}
Calculate engagement rate as likes/views * 100 and reach ratio as views/followers * 100. Return both as one-decimal or whole-number percentage strings. Give exactly 5 specific, practical tips based on these numbers. Explain uncertainty and avoid claiming causal certainty or guaranteeing growth. Each tip must be bilingual English then Burmese.
`,
    "tiktok_analysis",
    { type: "object", properties: { engagement: { type: "string" }, reach: { type: "string" }, tips: { type: "array", items: { type: "string" } } }, required: ["engagement", "reach", "tips"], additionalProperties: false }
  )));


const videoInput = (d: unknown) => z.object({ videoUrl: z.string().url().max(4096) }).parse(d);

export const aiGameplay = createServerFn({ method: "POST" })
  .inputValidator(videoInput)
  .handler(async ({ data }) => analyzeVideoWithGemini<{
    game: string; duration: string; scores: { label: string; value: number }[]; notes: string[];
  }>(data.videoUrl,
    "Analyze this gameplay video. Identify only what is visibly supported. Estimate game title and duration when possible; otherwise say Unknown. Score gameplay clarity, pacing, visual quality, audio, and engagement from 0-100. Give concise bilingual notes. Do not infer player identity or claim unseen events.",
    { type: "object", properties: {
      game: { type: "string" }, duration: { type: "string" },
      scores: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "integer" } }, required: ["label", "value"], additionalProperties: false } },
      notes: { type: "array", items: { type: "string" } }
    }, required: ["game", "duration", "scores", "notes"], additionalProperties: false }
  ));

export const aiHighlights = createServerFn({ method: "POST" })
  .inputValidator(videoInput)
  .handler(async ({ data }) => (await analyzeVideoWithGemini<{
    highlights: { start: string; end: string; title: string; score: number }[];
  }>(data.videoUrl,
    "Find up to 8 genuinely interesting highlight moments in this gameplay video. Return timestamps as MM:SS or HH:MM:SS, with start before end, a short bilingual title, and an excitement score 0-100. Only select moments actually visible in the video. If no clear highlights exist, return an empty array.",
    { type: "object", properties: { highlights: { type: "array", items: { type: "object", properties: {
      start: { type: "string" }, end: { type: "string" }, title: { type: "string" }, score: { type: "integer" }
    }, required: ["start", "end", "title", "score"], additionalProperties: false } } }, required: ["highlights"], additionalProperties: false }
  )).highlights);

export const aiFinalReview = createServerFn({ method: "POST" })
  .inputValidator(videoInput)
  .handler(async ({ data }) => analyzeVideoWithGemini<{
    verdict: "ready" | "minor" | "major";
    items: { area: string; score: number; note: string }[];
    priorities: string[];
    retention: string;
  }>(data.videoUrl,
    "Review this edited gaming video before publishing. Evaluate hook, pacing, cuts, transitions, effects, gameplay visibility, audio balance, captions readability, and 16:9 framing. Score each area 1-10 based only on what is observable. Provide 3-5 prioritized actionable fixes. Estimate retention risks cautiously; do not claim access to audience analytics. Verdict ready/minor/major should reflect the observed edit quality. Every user-facing string must be bilingual English then Burmese.",
    { type: "object", properties: {
      verdict: { type: "string", enum: ["ready", "minor", "major"] },
      items: { type: "array", items: { type: "object", properties: {
        area: { type: "string" }, score: { type: "integer" }, note: { type: "string" }
      }, required: ["area", "score", "note"], additionalProperties: false } },
      priorities: { type: "array", items: { type: "string" } },
      retention: { type: "string" }
    }, required: ["verdict", "items", "priorities", "retention"], additionalProperties: false }
  ));

export const aiGrowth = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ goal: s(200) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `မြန်မာနိုင်ငံရှိ gaming creator ၏ လက်ရှိပန်းတိုင်: "${data.goal}"
Create exactly 6 distinct, actionable growth experiments. Each must include a concrete action, why it may help, and a metric to compare over 1-2 weeks. Choose relevant approaches from hooks, retention, recurring series, community, consistency, and analytics. Do not repeat advice, judge the account without evidence, guarantee views/followers, or recommend bots, fake engagement, or spam. Every item must provide a complete English explanation followed by an equivalent Burmese explanation.
Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must have the same meaning and useful detail. Keep game names, app menu labels, technical terms, and hashtags in their standard form. Never omit either language.`,
    "growth",
    schemas.list
  )).items);
