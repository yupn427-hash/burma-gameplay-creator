import type { HeroEncyclopediaEntry } from "./services";
import { resolveSupportedHeroGame } from "./hero-game-support";

export type HeroComparisonRow = {
  id: string;
  titleEn: string;
  titleMy: string;
  left: string[];
  right: string[];
};

export type HeroComparison = {
  game: string;
  leftHero: string;
  rightHero: string;
  rows: HeroComparisonRow[];
};

function normalizedName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

function buildLines(entry: HeroEncyclopediaEntry): string[] {
  if (entry.buildItems.length) {
    return entry.buildItems.map((item) => item.name + " [" + item.phase + ", priority " + item.priority + "] — " + item.reason + (item.alternatives.length ? "; alternatives: " + item.alternatives.join(", ") : ""));
  }
  return entry.build;
}

export function buildHeroComparison(
  left: HeroEncyclopediaEntry,
  right: HeroEncyclopediaEntry,
): HeroComparison {
  const leftGame = resolveSupportedHeroGame(left.game);
  const rightGame = resolveSupportedHeroGame(right.game);
  if (!leftGame || !rightGame || leftGame.id !== rightGame.id) {
    throw new Error("Hero နှစ်ယောက်သည် ထောက်ပံ့ထားသော Game တစ်ခုတည်းမှ ဖြစ်ရပါမည်။");
  }
  if (normalizedName(left.hero) === normalizedName(right.hero)) {
    throw new Error("မတူညီသော Hero နှစ်ယောက်ကို ရွေးချယ်ပါ။");
  }

  const rows: HeroComparisonRow[] = [
    { id: "overview", titleEn: "Overview", titleMy: "အကျဉ်းချုပ်", left: [left.overview], right: [right.overview] },
    { id: "role", titleEn: "Role / Class", titleMy: "Role / Class", left: [left.role], right: [right.role] },
    { id: "difficulty", titleEn: "Difficulty", titleMy: "အသုံးပြုရန် အခက်အခဲ", left: [left.difficulty], right: [right.difficulty] },
    { id: "skills", titleEn: "Skills / Abilities", titleMy: "Skill / Ability များ", left: left.skills.map((skill) => `${skill.name} — ${skill.effect}`), right: right.skills.map((skill) => `${skill.name} — ${skill.effect}`) },
    { id: "combos", titleEn: "Combos / Play Patterns", titleMy: "Combo / ကစားပုံ", left: left.combos, right: right.combos },
    { id: "build", titleEn: "Build / Equipment", titleMy: "Build / ပစ္စည်းများ", left: buildLines(left), right: buildLines(right) },
    { id: "favorable", titleEn: "Favorable Matchups", titleMy: "အားသာသော Matchup များ", left: left.counters, right: right.counters },
    { id: "threats", titleEn: "Counters / Threats", titleMy: "သတိထားရမည့် Counter များ", left: left.threats, right: right.threats },
    { id: "matchups", titleEn: "Structured Matchups", titleMy: "Matchup Matrix", left: left.matchupDetails.map((item) => item.opponentHero + " — " + item.matchup + " (" + item.phase + "): " + item.reason + " [" + item.evidenceLevel + "]"), right: right.matchupDetails.map((item) => item.opponentHero + " — " + item.matchup + " (" + item.phase + "): " + item.reason + " [" + item.evidenceLevel + "]") },
    { id: "strengths", titleEn: "Strengths", titleMy: "အားသာချက်များ", left: left.strengths, right: right.strengths },
    { id: "weaknesses", titleEn: "Weaknesses", titleMy: "အားနည်းချက်များ", left: left.weaknesses, right: right.weaknesses },
    { id: "patchHistory", titleEn: "Dated Official Patch History", titleMy: "ရက်စွဲပါ Official Patch History", left: left.patchHistory.map((patch) => patch.patchVersion + " (" + patch.publishedAt + ") — " + patch.summary), right: right.patchHistory.map((patch) => patch.patchVersion + " (" + patch.publishedAt + ") — " + patch.summary) },
    { id: "sources", titleEn: "Retrieved Sources", titleMy: "ရရှိထားသော ရင်းမြစ်များ", left: left.sources.map((source) => source.title), right: right.sources.map((source) => source.title) },
  ];

  return {
    game: leftGame.canonicalName,
    leftHero: left.hero,
    rightHero: right.hero,
    rows,
  };
}
