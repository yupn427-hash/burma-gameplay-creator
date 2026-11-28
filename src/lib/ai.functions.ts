import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { askJson, schemas } from "./ai.server";

const s = (max = 2000) => z.string().trim().min(1).max(max);
const historySchema = z.array(z.object({ question: s(1000), answer: s(6000) })).max(10).optional();

export const aiIdeas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ game: s(100) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `ဂိမ်း: ${data.game}
Create exactly 6 high-quality gameplay video ideas for a gaming creator in Myanmar. Each idea must be a complete, ready-to-record mini production brief, not a vague one-line concept.

MANDATORY FACT-CHECKING:
- Treat the selected game as the only game universe. Never borrow heroes, skills, items, maps, modes, terminology, or mechanics from another game. In particular, never mix Honor of Kings with Mobile Legends: Bang Bang.
- Before naming a hero or describing a skill, verify that the hero belongs to the selected game and that the skill name, order, effect, crowd-control type, damage type, shield/immunity, and combo sequence are supported by the supplied web-search sources.
- Use official game/publisher sources first. If a detail is not verified, do not invent it. Either choose a better-supported hero/concept or clearly label the uncertain part as something the creator must confirm in-game.
- Do not invent exact damage values, cooldowns, durations, guaranteed kills, triple kills, or match outcomes. Present outcomes such as a multi-kill as a possible payoff, never a promise.
- If search results do not support a specific hero or skill, keep the idea general and explicitly say which in-game detail needs checking. Never pretend a source was found.

FOR EACH OF THE 6 IDEAS, include all of these labeled parts in BOTH languages:
1. Idea title and the correct game/hero (if verified).
2. Hook (a spoken/on-screen opening that fits the first 1-2 seconds; avoid false claims).
3. Gameplay sequence (step-by-step skill or action order; explain what each action does and why the order works; distinguish confirmed effects from situational advice).
4. Payoff / ending (a plausible moment viewers should watch for; state clearly that kills or wins depend on match conditions).
5. Editing and on-screen text (specific zoom, replay, skill-button highlight, timing, subtitles, or sound cue suggestions).
6. Fact-check note and sources (name the relevant source and include its exact URL for every game-specific mechanic; if no reliable source is available, say so and identify what to verify in the game).

Make all six concepts genuinely different: skill showcase, funny moment, challenge, beginner tutorial, team-fight/clutch decision, and audience-choice format. Give concrete recording instructions and explain the reasoning so a beginner can follow them. Do not use generic filler. Keep every idea detailed but concise enough to use directly.

Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must carry the same facts, steps, cautions, and source links. Do not shorten the Burmese explanation. Keep official hero/skill names in their standard form and explain them naturally in Burmese. Return exactly 6 items and no extra keys.`,
    "ideas",
    schemas.list,
    { webSearchQuery: `${data.game} official game publisher hero roster character skill descriptions abilities crowd control shield immunity gameplay guide` }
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
  .inputValidator((d) => z.object({ q: s(), history: historySchema, language: z.enum(["my", "en"]).default("my") }).parse(d))
  .handler(async ({ data }) => {
    const context = (data.history ?? []).slice(-10).map((item, index) => ({
      turn: index + 1,
      user_question: item.question,
      assistant_answer: item.answer,
    }));
    const languageInstruction = data.language === "my"
      ? `အဖြေကို မြန်မာဘာသာဖြင့်သာ ရေးပါ။ အင်္ဂလိပ်ဘာသာဖြင့် ဘာသာပြန်ချက်၊ English: စာတန်း သို့မဟုတ် အင်္ဂလိပ်ဝါကျများ မထည့်ပါနှင့်။ App အမည်နှင့် မဖြစ်မနေလိုအပ်သော နည်းပညာဝေါဟာရများကိုသာ မူရင်းအတိုင်းထားပြီး ပထမဆုံးတွေ့သည့်အခါ မြန်မာလို အဓိပ္ပာယ်ရှင်းပြပါ။ သဘာဝကျပြီး ရှင်းလင်းသော မြန်မာစကား၊ မှန်ကန်သော သဒ္ဒါနှင့် ပုဒ်ဖြတ်ပုဒ်ရပ်ကို သုံးပါ။`
      : `Write the answer in English only. Do not include a Burmese translation or mix languages. Keep app names and essential technical terms in their standard form.`;
    return (await askJson<{ answer: string }>(
      `သင်သည် မြန်မာနိုင်ငံရှိ gaming creator များအတွက် ဗီဒီယိုတည်းဖြတ်နည်းကို သင်ကြားပေးသော ကျွမ်းကျင်နည်းပြဖြစ်သည်။
ယခင်မေး/ဖြေမှတ်တမ်း (မရှိပါက []): ${JSON.stringify(context)}
ယခုမေးခွန်း: "${data.q}"

အဖြေကို မေးခွန်းနှင့် တိုက်ရိုက်သက်ဆိုင်အောင် ရေးပါ။ ပထမဆုံး အဖြေတို ၁-၂ ကြောင်းပေးပြီး၊ ထို့နောက် စတင်လေ့လာသူ လိုက်လုပ်နိုင်မည့် အဆင့်များကို ရှင်းပြပါ။ လိုအပ်ပါက "အဖြေတို", "အဆင့်လိုက်လုပ်နည်း", "ဥပမာ", "သတိပြုရန်" ခေါင်းစဉ်တိုများ သုံးပါ။ အဆင့်တိုင်းတွင် ဘာလုပ်ရမည်၊ ဘယ်နေရာတွင် ရှာရမည်၊ ဘယ်လိုလုပ်ရမည်နှင့် ဘာကြောင့်အသုံးဝင်သည်ကို ရှင်းပြပါ။ App version အလိုက် ကွာခြားနိုင်သည့် menu များကို အတည်မပြုဘဲ မဖန်တီးပါနှင့်။ Setting တန်ဖိုး၊ ကြာချိန်၊ transition၊ အသံပမာဏနှင့် export တန်ဖိုးများကို သေချာသိမှသာ ဖော်ပြပါ။ မသေချာပါက version အလိုက် ကွာနိုင်ကြောင်း ပြောပါ။ 16:9 landscape ပုံစံကို ထိန်းထားရန် ဦးစားပေးပြီး 9:16 သို့ ဖြတ်တောက်ရန် မညွှန်ကြားပါနှင့်။
ယခင်မေးခွန်းနှင့် ဆက်စပ်သည့် follow-up ဖြစ်ပါက မှတ်တမ်းကို အသုံးပြုပါ။ ခေါင်းစဉ်အသစ်ဖြစ်ပါက မသက်ဆိုင်သော မှတ်တမ်းကို လျစ်လျူရှုပါ။ ယခင်အဖြေမှားနေပါက ရှင်းလင်းစွာ ပြင်ဆင်ပါ။
ဘာသာစကားစည်းမျဉ်း: ${languageInstruction}
အဖြေကို ပြည့်စုံ၊ အဆင့်လိုက်၊ စတင်လေ့လာသူ နားလည်လွယ်အောင် ရေးပါ။ မလိုအပ်သော နိဒါန်းနှင့် အဆုံးသတ်စကား မထည့်ပါနှင့်။`,
      "answer",
      schemas.answer,
      /hero|character|skill|ability|item|build|counter|patch|meta|rank|shangguan|上官婉儿|ဂိမ်း|ဟီးရိုး|သူရဲကောင်း|စကေး|ပက်ချ်/i.test(data.q)
        ? { webSearchQuery: `${data.q} game character hero official source` }
        : undefined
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
Calculate engagement rate as likes/views * 100 and reach ratio as views/followers * 100. Return both as one-decimal or whole-number percentage strings. Give exactly 5 specific, practical tips based on these numbers. Each tip must state (a) which supplied metric it responds to, (b) one concrete action, (c) why that action may help, and (d) one metric to review after 7 days. Explain uncertainty, do not infer data not supplied, and never guarantee growth. Each tip must be bilingual English then Burmese.
`,
    "tiktok_analysis",
    { type: "object", properties: { engagement: { type: "string" }, reach: { type: "string" }, tips: { type: "array", items: { type: "string" } } }, required: ["engagement", "reach", "tips"], additionalProperties: false }
  )));


export const aiGrowth = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ goal: s(200) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `မြန်မာနိုင်ငံရှိ gaming creator ၏ လက်ရှိပန်းတိုင်: "${data.goal}"
Create exactly 6 distinct, actionable growth experiments. Each must include a concrete action, why it may help, and a metric to compare over 1-2 weeks. Choose relevant approaches from hooks, retention, recurring series, community, consistency, and analytics. Do not repeat advice, judge the account without evidence, guarantee views/followers, or recommend bots, fake engagement, or spam. Every item must provide a complete English explanation followed by an equivalent Burmese explanation.
Every user-facing string must contain a complete English version first and a complete Burmese version second, using exactly this pattern: "English: ...\\nမြန်မာဘာသာ: ...". Both versions must have the same meaning and useful detail. Keep game names, app menu labels, technical terms, and hashtags in their standard form. Never omit either language.`,
    "growth",
    schemas.list
  )).items);


export const aiTikTokConnected = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    displayName: s(100),
    verified: z.boolean(),
    followers: z.number().int().min(0).max(1000000000),
    following: z.number().int().min(0).max(1000000000),
    likes: z.number().int().min(0).max(100000000000),
    videos: z.number().int().min(0).max(10000000),
  }).parse(d))
  .handler(async ({ data }) => askJson<{ overview: string; tips: string[] }>(
    `You are a careful TikTok growth coach for a Myanmar gaming creator. Use ONLY these account-owner-authorized TikTok Display API profile totals. These are not performance analytics.
Display name: ${data.displayName}
Verified: ${data.verified}
Followers: ${data.followers}
Following: ${data.following}
Lifetime likes: ${data.likes}
Published video count: ${data.videos}
Explain what these totals can and cannot reveal. Do not invent views, per-video likes, comments, shares, saves, watch time, retention, demographics, posting frequency, traffic sources, or historical growth.
Do not calculate engagement rate. Lifetime likes divided by video count is only a rough lifetime likes-per-published-video indicator, not a recent average or engagement rate; label its limitations if mentioned. Do not divide by zero. Do not assume a high/low following-to-follower ratio is inherently bad. Avoid unsupported benchmarks.
Return a useful account snapshot, then exactly 5 practical recommendations specifically for a gaming creator. Each recommendation must state: the metric-based observation (or clearly label it as a hypothesis), one concrete action, why it may help, and what the creator can manually measure over the next 7 days (for example posts published, comments received, or follower change). Include a realistic 7-day starter plan with one short action per day inside the overview or tips. Avoid generic advice, unsupported conclusions, and guaranteed growth.
LANGUAGE AND WRITING QUALITY ARE CRITICAL:
- Every string must be bilingual English first, then a complete and equivalent Burmese explanation, using exactly "English: ...\\nမြန်မာဘာသာ: ...".
- Write Burmese in natural, clear, everyday Myanmar language that a beginner gaming creator can understand. Prefer familiar words; when an English technical term is necessary, keep the term and explain its meaning briefly in Burmese the first time.
- Use complete sentences with a clear subject and action. Do not output fragments, unfinished phrases, abrupt cut-offs, shorthand, awkward literal translations, or isolated keywords.
- Keep each sentence focused on one idea. Use correct Burmese word order, particles, postpositions, and natural connectors such as "ဒါကြောင့်", "ဥပမာ", and "အဲဒီအတွက်" only where they fit.
- Use Burmese punctuation consistently. End complete sentences with appropriate Burmese punctuation (။) and separate list items clearly. Do not leave a sentence ending mid-thought.
- The Burmese version must preserve all useful details, steps, conditions, and cautions from the English version; do not shorten it into a vague summary.
- Give concrete examples relevant to gameplay videos when useful. Explain what to do, how to do it, and what result to observe. Avoid vague advice such as "content ကောင်းအောင်လုပ်ပါ" without explaining the action.
- Before returning, silently proofread every English and Burmese string for grammar, clarity, completeness, punctuation, and matching meaning. Rewrite any awkward or incomplete phrase.
Every string must follow the required bilingual format exactly.`,
    "tiktok_connected_analysis",
    { type: "object", properties: { overview: { type: "string" }, tips: { type: "array", items: { type: "string" } } }, required: ["overview", "tips"], additionalProperties: false }
  ));
