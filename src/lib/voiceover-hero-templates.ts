import { HOK_GLOBAL_LORE_REGISTRY } from "@/lib/hok-global-lore-registry";

export type VoiceoverHeroTemplateId =
  | "hero-breakdown"
  | "skill-combo-mastery"
  | "ranked-match-plan"
  | "positioning-mistakes"
  | "matchups-team-synergy";

export type VoiceoverHeroTemplate = {
  id: VoiceoverHeroTemplateId;
  title: string;
  titleMy: string;
  description: string;
  descriptionMy: string;
  focus: string;
};

const HERO_TEMPLATES: VoiceoverHeroTemplate[] = [
  {
    id: "hero-breakdown",
    title: "Complete Hero Breakdown",
    titleMy: "Hero အပြည့်အစုံ လေ့လာခြင်း",
    description: "Role, strengths, weaknesses and a complete match flow",
    descriptionMy: "Role၊ အားသာချက်၊ အားနည်းချက်နဲ့ ပွဲစဉ်တစ်လျှောက် ကစားပုံ",
    focus: "Build a complete beginner-to-intermediate hero guide: explain the hero's verified role and lane, practical strengths and limitations, how to approach the early, mid and late game, what decisions matter most, and who benefits from this playstyle. Make it a coherent teaching narrative, not a list.",
  },
  {
    id: "skill-combo-mastery",
    title: "Skill & Combo Mastery",
    titleMy: "Skill နဲ့ Combo ကျွမ်းကျင်မှု",
    description: "Ability purpose, sequencing, execution and practice",
    descriptionMy: "Skill အသုံးဝင်ပုံ၊ အစီအစဉ်၊ လက်တွေ့အသုံးချမှုနဲ့ လေ့ကျင့်နည်း",
    focus: "Teach practical ability usage and combo decision-making. Explain only skill effects and names that are confidently known; cover sequencing logic, target selection, timing, range or cooldown only when verified, follow-up options, common execution errors, and a short practice routine. Do not invent exact damage, cooldowns or skill descriptions.",
  },
  {
    id: "ranked-match-plan",
    title: "Ranked Match Strategy",
    titleMy: "Ranked ပွဲစဉ် အနိုင်ယူနည်း",
    description: "Lane phase, rotations, objectives and late-game decisions",
    descriptionMy: "Lane အစပိုင်း၊ Rotation၊ Objective နဲ့ နောက်ပိုင်းဆုံးဖြတ်ချက်များ",
    focus: "Create a ranked-match coaching story from opening minutes through mid game and late game. Explain lane priorities, safe farming or pressure, rotations, objective timing, team communication and how to adapt when ahead or behind. Keep advice specific to the hero's verified role without claiming a universal build or guaranteed win.",
  },
  {
    id: "positioning-mistakes",
    title: "Advanced Positioning & Mistakes",
    titleMy: "အဆင့်မြင့် Positioning နဲ့ အမှားများ",
    description: "Map awareness, team-fight timing and five fixable mistakes",
    descriptionMy: "Map Awareness၊ Team Fight အချိန်ကိုက်မှုနဲ့ ပြင်ဆင်သင့်တဲ့ အမှားများ",
    focus: "Explain how this hero should position before, during and after a fight based on verified range, mobility and role. Teach map awareness, threat tracking, engage and disengage timing, target priority, and five realistic mistakes paired with clear corrections. Avoid describing abilities the hero does not have.",
  },
  {
    id: "matchups-team-synergy",
    title: "Counters & Team Synergy",
    titleMy: "ပြိုင်ဘက်တုံ့ပြန်နည်းနဲ့ အသင်းလိုက် ပေါင်းစပ်မှု",
    description: "Threat types, ally roles and adapting to team compositions",
    descriptionMy: "အန္တရာယ်ရှိတဲ့ ပြိုင်ဘက်အမျိုးအစား၊ မိတ်ဖက် Role နဲ့ အသင်းဖွဲ့စည်းပုံ",
    focus: "Explain matchup principles and team synergy using role and threat archetypes first. Describe what kinds of enemy pressure are difficult, what ally roles complement the hero, how to coordinate in team fights, and how to adapt when the draft is unfavorable. Name specific counter or synergy heroes only when the matchup is confidently established; never fabricate a counter list.",
  },
];

function normalizeHeroName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function getVoiceoverHeroOptions(): string[] {
  return [...new Set(
    HOK_GLOBAL_LORE_REGISTRY
      .filter((entry) => entry.verification.startsWith("official-page-name-checked"))
      .map((entry) => entry.name),
  )].sort((a, b) => a.localeCompare(b));
}

export function resolveVoiceoverHeroName(value: string): string {
  const requested = normalizeHeroName(value);
  if (!requested) return "";
  const entry = HOK_GLOBAL_LORE_REGISTRY.find((candidate) =>
    candidate.verification.startsWith("official-page-name-checked") &&
    candidate.aliases.some((alias) => normalizeHeroName(alias) === requested),
  );
  return entry?.name ?? value.trim();
}

export function getVoiceoverHeroTemplates(heroName: string): VoiceoverHeroTemplate[] {
  return heroName.trim().length >= 2 ? HERO_TEMPLATES : [];
}

export function buildVoiceoverHeroPrompt(heroName: string, templateId: VoiceoverHeroTemplateId): string {
  const hero = resolveVoiceoverHeroName(heroName);
  const template = HERO_TEMPLATES.find((item) => item.id === templateId);
  if (!hero || !template) throw new Error("A valid Honor of Kings hero and template are required.");

  return [
    "Create a high-quality, approximately five-minute spoken gaming voice-over script for Honor of Kings Global.",
    `Exact hero: ${hero}. Topic: ${template.title}.`,
    template.focus,
    "Accuracy rules: distinguish Honor of Kings Global from other MOBA games; never mix up heroes with similarly named characters from other games. Do not invent skills, skill names, damage values, cooldowns, items, patch changes, lane assignments, counters, or current meta claims. Use only game knowledge you can state confidently. If a detail is uncertain or patch-dependent, leave it out and explain the evergreen principle instead. Do not claim that a build is current.",
    "Narrative quality: open with a strong creator-style hook; establish why the topic matters; develop several distinct, progressively useful teaching beats; include concrete in-match decision examples without pretending they happened in supplied footage; connect each section naturally; finish with a memorable takeaway. Avoid generic filler, repeated advice, fake statistics, clickbait promises, headings, bullet points, and stage directions.",
    "Duration: target about five minutes at natural narration speed. For English, aim for roughly 700-800 spoken words. For Burmese or mixed language, write enough fluent spoken content to reach approximately five minutes rather than using an English word count. Do not pad by repeating ideas.",
    "Language: follow the selected language setting exactly: natural spoken Burmese, natural spoken English, or natural Burmese-English code-switching. Keep established hero and game terminology where useful.",
    "Return only the narration script, ready for recording. Do not include a preface, source list, markdown, or notes to the creator.",
  ].join("\n\n");
}
