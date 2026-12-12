export type VoiceoverLanguage = "my" | "en" | "mixed";
export type VoiceoverScriptLength = "short" | "standard" | "long" | "five-minute";

export const VOICEOVER_VOICES = ["Kore", "Puck", "Zephyr", "Aoede", "Fenrir", "Charon"] as const;
export const VOICEOVER_STYLES = [
  "energetic gaming narrator",
  "calm and clear storyteller",
  "excited esports commentator",
  "friendly conversational creator",
  "dramatic suspense gaming narrator",
  "confident tactical esports coach",
  "cinematic storytelling narrator",
  "warm and expressive Burmese storyteller",
] as const;

export type VoiceoverProject = {
  id: string;
  title: string;
  prompt: string;
  script: string;
  language: VoiceoverLanguage;
  voice: string;
  style: string;
  customStyle?: string;
  pronunciationGuide?: string;
  paragraphDirections?: Record<string, string>;
  scriptLength: VoiceoverScriptLength;
  updatedAt: number;
};

export const VOICEOVER_HISTORY_KEY = "bgc-voiceover-projects-v1";
export const MAX_VOICEOVER_PROJECTS = 100;

export function parseVoiceoverHistory(raw: string | null): VoiceoverProject[] {
  if (!raw || raw.length > 1_000_000) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is VoiceoverProject =>
      !!item
      && typeof item === "object"
      && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 100
      && typeof item.title === "string" && item.title.length > 0 && item.title.length <= 100
      && typeof item.prompt === "string" && item.prompt.length <= 1200
      && typeof item.script === "string" && item.script.length <= 20000
      && (item.language === "my" || item.language === "en" || item.language === "mixed")
      && typeof item.voice === "string" && (VOICEOVER_VOICES as readonly string[]).includes(item.voice)
      && typeof item.style === "string" && (VOICEOVER_STYLES as readonly string[]).includes(item.style)
      && (item.customStyle === undefined || (typeof item.customStyle === "string" && item.customStyle.length <= 180))
      && (item.pronunciationGuide === undefined || (typeof item.pronunciationGuide === "string" && item.pronunciationGuide.length <= 80))
      && (item.paragraphDirections === undefined || (
        !!item.paragraphDirections
        && typeof item.paragraphDirections === "object"
        && !Array.isArray(item.paragraphDirections)
        && Object.entries(item.paragraphDirections).length <= 40
        && Object.entries(item.paragraphDirections).every(([key, value]) => /^\\d+$/.test(key) && typeof value === "string" && value.length <= 120)
      ))
      && (item.scriptLength === undefined || item.scriptLength === "short" || item.scriptLength === "standard" || item.scriptLength === "long" || item.scriptLength === "five-minute")
      && typeof item.updatedAt === "number"
      && Number.isSafeInteger(item.updatedAt)
      && item.updatedAt >= 0
      && item.updatedAt <= 8_640_000_000_000_000
    ).map((item) => ({ ...item, scriptLength: item.scriptLength ?? "standard" })).slice(0, MAX_VOICEOVER_PROJECTS);
  } catch {
    return [];
  }
}

export function upsertVoiceoverProject(
  projects: VoiceoverProject[],
  project: VoiceoverProject,
): VoiceoverProject[] {
  return [
    project,
    ...projects.filter((item) => item.id !== project.id),
  ].slice(0, MAX_VOICEOVER_PROJECTS);
}

export function removeVoiceoverProject(
  projects: VoiceoverProject[],
  id: string,
): VoiceoverProject[] {
  return projects.filter((item) => item.id !== id);
}
