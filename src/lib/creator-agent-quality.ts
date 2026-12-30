import type { ContentPackageInput, ContentPackageItem } from "@/lib/services";

export type CreatorAgentQualityIssue = {
  packageIndex: number;
  field: string;
  message: string;
};

export type CreatorAgentQualityReport = {
  passed: boolean;
  score: number;
  issues: CreatorAgentQualityIssue[];
};

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function estimateSpokenSeconds(script: string, language: ContentPackageInput["language"]): number {
  const burmeseCharacters = (script.match(/[\u1000-\u109F\uAA60-\uAA7F]/g) ?? []).length;
  const englishWords = script.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  return language === "my"
    ? burmeseCharacters / 7.5
    : Math.max(englishWords / 2.6, script.trim().split(/\s+/).filter(Boolean).length / 2.6);
}

export function reviewCreatorPackages(
  items: ContentPackageItem[],
  input: ContentPackageInput,
): CreatorAgentQualityReport {
  const issues: CreatorAgentQualityIssue[] = [];
  const add = (packageIndex: number, field: string, message: string) => issues.push({ packageIndex, field, message });

  if (items.length !== 5) {
    add(0, "items", "Exactly five content packages are required.");
  }

  const seenScripts = new Set<string>();
  items.forEach((item, index) => {
    for (const field of ["title", "concept", "hook", "audienceFit", "format", "payoff", "editing", "script", "caption", "cta"] as const) {
      if (!nonEmpty(item[field])) add(index + 1, field, `${field} must not be empty.`);
    }

    if (!Array.isArray(item.titleOptions) || item.titleOptions.length !== 5 || item.titleOptions.some((value) => !nonEmpty(value))) {
      add(index + 1, "titleOptions", "Provide five non-empty title options.");
    }
    if (!Array.isArray(item.thumbnailTexts) || item.thumbnailTexts.length !== 3 || item.thumbnailTexts.some((value) => !nonEmpty(value))) {
      add(index + 1, "thumbnailTexts", "Provide three thumbnail text options.");
    }
    if (!Array.isArray(item.sequence) || item.sequence.length !== 3 || item.sequence.some((value) => !nonEmpty(value))) {
      add(index + 1, "sequence", "Provide exactly three actionable recording steps.");
    }
    if (!Array.isArray(item.hashtags) || item.hashtags.length !== 8 || item.hashtags.some((value) => !nonEmpty(value))) {
      add(index + 1, "hashtags", "Provide exactly eight non-empty hashtags.");
    } else if (new Set(item.hashtags.map((tag) => tag.trim().toLowerCase())).size !== 8) {
      add(index + 1, "hashtags", "Hashtags must be unique.");
    }

    const normalizedScript = nonEmpty(item.script) ? item.script.replace(/\s+/g, " ").trim().toLowerCase() : "";
    if (normalizedScript && seenScripts.has(normalizedScript)) add(index + 1, "script", "Scripts must be materially different.");
    if (normalizedScript) seenScripts.add(normalizedScript);

    if (nonEmpty(item.script)) {
      const seconds = estimateSpokenSeconds(item.script, input.language);
      const target = Number(input.duration);
      if (seconds < target * 0.45 || seconds > target * 1.8) {
        add(index + 1, "duration", `Estimated spoken duration is ${Math.round(seconds)}s; target is ${target}s.`);
      }
    }

    if (input.platform === "tiktok" && nonEmpty(item.facebookVersion)) {
      add(index + 1, "facebookVersion", "Facebook adaptation should be empty when not requested.");
    }
    if (input.platform === "facebook" && nonEmpty(item.tiktokVersion)) {
      add(index + 1, "tiktokVersion", "TikTok adaptation should be empty when not requested.");
    }
  });

  const score = Math.max(0, 100 - issues.length * 8);
  return { passed: issues.length === 0, score, issues };
}
