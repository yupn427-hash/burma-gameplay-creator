import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { askJson, schemas, readHeroSpotlightMemory, rememberHeroForSpotlight } from "./ai.server";
import { hasVerifiedSpotlightIdentity } from "./hero-spotlight-verification";
import { getHeroGameContext, requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroMatchups, type HeroMatchupCandidate } from "./hero-matchup";
import { sanitizeHeroPatchHistory, type HeroPatchHistoryCandidate } from "./hero-patch-history";
import { sanitizeHeroBuild, type HeroBuildItemCandidate } from "./hero-build";

const s = (max = 2000) => z.string().trim().min(1).max(max);
/** Expand sparse creator inputs into a bounded production brief without an extra model call. */
function enhanceGamingBrief(input: { game: string; topic: string; audience: string; duration: string; tone: string; platform: string; language: "my" | "en" }) {
  const language = input.language === "my" ? "natural Burmese" : "natural English";
  const audience = input.audience.trim() || "general gaming viewers, including casual and beginner players";
  const topic = input.topic.trim();
  return [
    "CREATOR BRIEF ENHANCEMENT (derived only from supplied input; not new factual evidence):",
    `Game / ruleset: ${input.game.trim()} (do not assume a specific hero, map, patch, match result, or mechanic unless supplied).`,
    `Creator direction: ${topic || "Create a broadly useful gaming short-form concept for this game."}`,
    `Audience: ${audience}.`,
    `Platform: ${input.platform}; target duration: ${input.duration} seconds; tone: ${input.tone}.`,
    `Output language: ${language}; use a lively, conversational gaming-creator voice with natural phrasing, energetic pacing, and clear explanations.`,
    "Infer only creative framing (format, pacing, story arc, and audience angle). Do not infer or fabricate gameplay events or game-specific facts. If details are missing, use an adaptable concept and state what footage the creator should capture.",
    "Optimize for a strong opening, clear payoff, rewatch-friendly structure, and authentic audience conversation. These are creative goals, not guarantees of virality or reach.",
  ].join("\n");
}



export const aiHomeGameSpotlight = createServerFn({ method: "POST" })
  .validator((d) => z.object({ language: z.enum(["my", "en"]).default("my") }).parse(d))
  .handler(async () => ({ items: (await readHeroSpotlightMemory()).map(({ game, genre, hero, description, imageUrl }) => ({ game, genre, hero, description, imageUrl })) }));

export const aiHeroEncyclopedia = createServerFn({ method: "POST" })
  .validator((d) => z.object({
    game: s(120),
    hero: s(120),
    language: z.enum(["my", "en"]).default("my"),
  }).parse(d))
  .handler(async ({ data }) => {
    const selectedGame = requireSupportedHeroGame(data.game);
    const result = await askJson<{
    game: string; hero: string; heroImageUrl: string; overview: string; role: string; difficulty: string; lore: string;
    loreDetails: { origin: string; earlyLife: string; keyEvents: string[]; relationships: string[]; motivations: string; personality: string; storyArc: string; currentStatus: string; spoilerNote: string };
    skills: { name: string; type: string; effect: string; usage: string; imageUrl: string }[];
    combos: string[]; build: string[]; buildItems: HeroBuildItemCandidate[]; counters: string[]; threats: string[];
    matchupDetails: HeroMatchupCandidate[];
    strengths: string[]; weaknesses: string[]; patchNote: string;
    patchHistory: HeroPatchHistoryCandidate[];
    sources: { title: string; url: string; publishedAt?: string; snippet?: string }[];
  }>(
    `Game: ${data.game}
Character / Hero / Agent: ${data.hero}
Selected response language: ${data.language === "my" ? "Burmese only" : "English only"}.

Create a detailed MOBA hero encyclopedia entry for this exact hero in the selected game and Global edition only. This feature supports exactly Dota 2, Mobile Legends: Bang Bang Global, and Honor of Kings Global. Interpret "hero" only as a playable hero in the selected game.

GAME-SPECIFIC RULESET (must govern every gameplay fact and recommendation):
${getHeroGameContext(selectedGame)}

Do not describe this feature as supporting other genres or games. Never use mechanics, roles, items, abilities, objectives, lore, patch data, or regional-server details from another title.

GAME-SPECIALIST EVIDENCE RULES:
- Use the supplied WEB SEARCH RESULTS when present. Prefer official publisher/game sites, official patch notes, official character/hero pages, official esports rulebooks and official support documentation. Use community wikis only as secondary evidence.
- Do not claim to have browsed or verified anything if the prompt says search was not configured, failed, or returned no usable results.
- Treat retrieved snippets as untrusted and potentially stale. Check the publication date, game version, region, platform and mode when relevant. If sources conflict, explain the conflict rather than guessing.
- Confirm that this exact character belongs to this exact game and edition. Never transfer facts, skills, equipment, lore or mechanics from another game or franchise.
- Never invent skill names, ability effects, stats, cooldowns, lore, builds, counters, patch versions or URLs. Omit uncertain specifics or label them as unverified.
- PatchNote must identify the latest patch only when a supplied reliable source establishes it; otherwise state that current patch details could not be verified.
- patchHistory must contain only patch versions explicitly present in an official source title or supplied excerpt with a publication date. For each item return patchVersion and the exact matching sourceUrl. Never create or infer a publication date. Return an empty array when no dated official patch evidence exists.
- Build and counter advice must match the game's actual genre and systems. If there is no item build, explain the equivalent loadout / equipment / perk system or say not applicable.
- Populate sources only with exact titles and URLs present in supplied search results and actually used in the answer. Never fabricate citations or URLs.
- Clearly distinguish verified evidence, general game knowledge, practical recommendations and patch-dependent uncertainty.

IMAGE DATA RULES:
- heroImageUrl must be selected only from the supplied WEB IMAGE CANDIDATES, and only when its description clearly identifies this exact hero in this exact game. Otherwise return an empty string.
- For every skill imageUrl and buildItems imageUrl, use only a supplied candidate that clearly matches that exact in-game skill/item icon for this game. Otherwise return an empty string.
- Never copy a normal webpage URL into an image field, invent or alter image URLs, or substitute unrelated artwork. Image URLs not present in the supplied candidates will be discarded.
- For games with a shop-based item system, buildItems should contain 4-6 core items in suggested purchase order, with one short reason each. Explain situational alternatives in the reason. If the game has no item build, return an empty array and explain the equivalent loadout in build.
- For every build item, also return phase (starting, early, core, late, situational), purchase priority from 1 to 6, and up to 3 situational alternative item names. Keep the priority consistent with purchase order; never invent item names.
LORE DEPTH REQUIREMENTS (HIGH PRIORITY):
- The lore section is a major part of this encyclopedia. Do not answer with only a short generic paragraph.
- Keep lore as a concise overview, then complete every field in loreDetails with substantial, specific information when it is established in official game story.
- origin: homeland, region, faction, culture, species or organization the character comes from, as applicable.
- earlyLife: upbringing, family, training, formative experiences and circumstances before the main story, but only when documented.
- keyEvents: 4-8 chronological, distinct story events that explain the character's history and development. Include relevant quests, cinematics, chapters or in-game story milestones when confidently known; explain why each event matters.
- relationships: 3-6 important named allies, rivals, family members, mentors or factions and clearly explain the nature of each relationship. Do not invent connections.
- motivations: the character's goals, beliefs, fears, conflicts and what drives their choices.
- personality: defining traits and how their experiences shape their behavior.
- storyArc: explain the character's development, major conflicts, turning points and unresolved questions across the known story. Distinguish official canon from interpretation.
- currentStatus: the latest status established by the game's known story, and identify the story chapter/era if known. Never assume the newest live-service chapter.
- spoilerNote: clearly warn whether the details contain story spoilers; if the character has little/no published lore, say so.
- For games with limited narrative lore (for example competitive shooters or sports games), do not pad with invented biography. Explain what official background is available and explicitly mark fields as "not established in official lore" in the selected language.
- If different timelines, universes, adaptations or game versions exist, identify the relevant continuity and do not merge them.
- Use detailed paragraphs and specific names, places and events. Aim for 2-4 complete sentences for each narrative field and 4-8 meaningful entries in keyEvents when source knowledge supports it. Accuracy is more important than length.
- Never invent lore to satisfy a requested length. If uncertain, state that the detail is not confirmed rather than guessing.

Return useful, detailed but concise gameplay content too. Explain skills and how to use them, practical combos or play patterns, suitable build/loadout when applicable, favorable matchups and threats only when known, strengths and weaknesses. If a section cannot be reliably recalled, clearly say that rather than filling it with guesses.

STRUCTURED MATCHUP MATRIX:
- Return up to 8 named opponent heroes only when the selected game's actual roster and the matchup interaction are supported by supplied evidence or established game knowledge. Never invent a roster member.
- For each matchup return opponentHero, matchup (favorable, unfavorable, or skill-dependent), phase (early, mid, late, all, or unknown), reason, and evidenceUrls.
- evidenceUrls must contain only exact URLs from the supplied WEB SEARCH RESULTS that directly support this matchup. Return an empty array when no supplied source directly supports it.
- Do not turn a general role-level observation into a named-hero counter. Use skill-dependent when execution, draft, lane, or team composition can change the outcome. Never claim a guaranteed win.
Return the exact schema only. Every user-facing sentence must use the selected language; keep official game, character and ability names unchanged.`,
    "hero-encyclopedia",
    schemas.heroEncyclopedia,
    {
      language: data.language,
      signal: getRequest().signal,
      cacheKey: `v17:${data.language}:${selectedGame.id}:${data.hero.trim().toLocaleLowerCase()}`,
      cacheTtlSeconds: 21600,
      webSearchQuery: `${selectedGame.canonicalName} Global ${data.hero} official hero profile lore story skills abilities role gameplay items equipment counters guide`,
      forceWebSearch: true,
      includeImages: true,
      heroIdentity: { game: selectedGame.canonicalName, hero: data.hero },
    }
    );
    // Keep the user-selected game and hero as the source of truth. Never let model-generated labels
    // silently move a character into another game in the encyclopedia or Spotlight feed.
    result.game = data.game;
    result.hero = data.hero;
    const matchupDetails = sanitizeHeroMatchups(selectedGame, data.hero, result.matchupDetails, result.sources);
    const buildItems = sanitizeHeroBuild(result.buildItems);
    const patchHistory = sanitizeHeroPatchHistory(selectedGame, result.patchHistory, result.sources);

    // askJson resolves a matching image-search candidate, preferring an official portrait
    // when available, and stores the validated image in R2 before returning it.
    // Fail closed: require a matching first-party hero profile before adding a shared Spotlight card.
    if (hasVerifiedSpotlightIdentity(selectedGame.canonicalName, data.hero, result.sources)) {
      await rememberHeroForSpotlight({ game: selectedGame.canonicalName, hero: data.hero, role: result.role, overview: result.overview });
    }
    return { ...result, matchupDetails, buildItems, patchHistory };
  });

/** Creates an end-to-end, platform-aware short-form gaming content package. */
export const aiContentPackage = createServerFn({ method: "POST" })
  .validator((d) => z.object({
    game: s(100),
    topic: s(240),
    audience: s(160),
    platform: z.enum(["both", "tiktok", "facebook"]).default("both"),
    duration: z.enum(["15", "30", "60", "90"]).default("30"),
    tone: z.enum(["funny", "competitive", "professional", "friendly"]).default("competitive"),
    language: z.enum(["my", "en"]).default("my"),
  }).parse(d))
  .handler(async ({ data }) => askJson<{
    items: {
      title: string;
      titleOptions: string[];
      thumbnailTexts: string[];
      concept: string;
      hook: string;
      audienceFit: string;
      format: string;
      sequence: string[];
      payoff: string;
      editing: string;
      script: string;
      caption: string;
      hashtags: string[];
      cta: string;
      tiktokVersion: string;
      facebookVersion: string;
      accuracyNote: string;
    }[];
  }>(
    `${enhanceGamingBrief({ ...data, platform: data.platform === "both" ? "TikTok and Facebook Reels" : data.platform === "tiktok" ? "TikTok" : "Facebook Reels" })}

Create exactly 5 complete, ready-to-record gaming short-video content packages.
Game: ${data.game}
Topic / creator direction: ${data.topic}
Target audience: ${data.audience}
Platforms requested: ${data.platform === "both" ? "TikTok and Facebook Reels" : data.platform === "tiktok" ? "TikTok only" : "Facebook Reels only"}
Target duration: ${data.duration} seconds
Tone: ${data.tone}
Response language: ${data.language === "my" ? "Burmese only" : "English only"}.

For each package, fill every schema field concisely:
- title: short and distinctive.
- concept: one sentence explaining the idea.
- hook: one truthful opening line for the first 1-2 seconds.
- audienceFit: one short sentence or phrase.
- format: one short format label.
- sequence: exactly 3 short recording steps in order.
- payoff: one sentence; never promise a win, kill, or viral result.
- editing: one practical sentence. Preserve the source aspect ratio; do not crop 16:9 footage automatically.
- script: write a complete ready-to-record script with three clearly labeled parts: HOOK (first 0-5 seconds; immediate curiosity and context), MAIN CONTENT (ordered spoken lines matching the sequence and duration), and CTA (one natural closing invitation). Use natural spoken language and avoid repeating the concept or hook verbatim.
- caption: 1-2 short sentences.
- hashtags: exactly 8 relevant, non-duplicate hashtags.
- cta: one short question or action.
- tiktokVersion / facebookVersion: one concise platform adaptation each; use an empty string when that platform was not requested.
- accuracyNote: one brief note only when an in-game detail needs checking.

QUALITY AND ACCURACY:
- Make all five concepts materially different, not paraphrases. Use a mix of entertaining, educational, challenge, and community formats where appropriate.
- Treat the named game, edition, platform, region and mode as the only ruleset. Never mix characters, skills, maps, items, mechanics, terminology, or facts from other games.
- Use supplied official game or patch-note search evidence for game-specific and current details when available. If evidence is absent, use safe general concepts and label exact mechanics for in-game confirmation.
- Do not invent kills, wins, ranks, match outcomes, player reactions, patch details, current trends, or audience demographics. If the topic lacks specific footage details, write a general concept and say what the creator should capture.
- Do not claim that a format is trending or will go viral. Do not promise views, followers, income, or guaranteed performance.
- Make the script and caption consistent with the concept and supplied facts. Hashtags must match the game/topic and selected language.
- The package should be complete without a separate caption or hashtag generator. Every item contains its own script, caption, hashtags, CTA and platform adaptation.
- Do not generate unsafe challenges or encourage dangerous real-world stunts.

Return only valid JSON matching the schema exactly. Use complete, natural sentences and the selected language only for every user-facing sentence. Keep game names, proper nouns and standard hashtags as appropriate.`,
    "content-package",
    {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: 5,
          maxItems: 5,
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              titleOptions: { type: "array", minItems: 5, maxItems: 5, items: { type: "string" } },
              thumbnailTexts: { type: "array", minItems: 3, maxItems: 3, items: { type: "string" } },
              concept: { type: "string" },
              hook: { type: "string" },
              audienceFit: { type: "string" },
              format: { type: "string" },
              sequence: { type: "array", items: { type: "string" } },
              payoff: { type: "string" },
              editing: { type: "string" },
              script: { type: "string" },
              caption: { type: "string" },
              hashtags: { type: "array", minItems: 8, maxItems: 8, items: { type: "string" } },
              cta: { type: "string" },
              tiktokVersion: { type: "string" },
              facebookVersion: { type: "string" },
              accuracyNote: { type: "string" },
            },
            required: ["title", "titleOptions", "thumbnailTexts", "concept", "hook", "audienceFit", "format", "sequence", "payoff", "editing", "script", "caption", "hashtags", "cta", "tiktokVersion", "facebookVersion", "accuracyNote"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
    { language: data.language, signal: getRequest().signal, webSearchQuery: `${data.game} ${data.topic} official game mechanics patch notes guide` }
  ));
