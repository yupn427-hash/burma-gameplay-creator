export type VoiceoverLanguage = "my" | "en" | "mixed";

export type VoiceoverProject = {
  id: string;
  title: string;
  prompt: string;
  script: string;
  language: VoiceoverLanguage;
  voice: string;
  style: string;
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
      && typeof item.id === "string"
      && typeof item.title === "string" && item.title.length <= 100
      && typeof item.prompt === "string" && item.prompt.length <= 1200
      && typeof item.script === "string" && item.script.length <= 6000
      && (item.language === "my" || item.language === "en" || item.language === "mixed")
      && typeof item.voice === "string"
      && typeof item.style === "string"
      && typeof item.updatedAt === "number"
      && Number.isFinite(item.updatedAt)
      && Math.abs(item.updatedAt) <= 8_640_000_000_000_000
    ).slice(0, MAX_VOICEOVER_PROJECTS);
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
