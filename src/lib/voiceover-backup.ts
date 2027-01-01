import { parseVoiceoverHistory, type VoiceoverProject } from "./voiceover-history";

export type VoiceoverBackup = {
  type: "burma-gameplay-voiceover-backup";
  version: 1;
  exportedAt: string;
  projects: VoiceoverProject[];
  pronunciationDictionary: string;
};

export function buildVoiceoverBackup(projects: VoiceoverProject[], pronunciationDictionary: string): VoiceoverBackup {
  return {
    type: "burma-gameplay-voiceover-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    projects,
    pronunciationDictionary,
  };
}

export function parseVoiceoverBackup(raw: string): VoiceoverBackup | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (record['type'] !== "burma-gameplay-voiceover-backup" || record['version'] !== 1) return null;
  if (!Array.isArray(record['projects'])) return null;
  if (typeof record['pronunciationDictionary'] !== "string" || record['pronunciationDictionary'].length > 4000) return null;
  const projects = parseVoiceoverHistory(JSON.stringify(record['projects']));
  // Reject if any project entry was invalid and silently dropped.
  if (projects.length !== record['projects'].length) return null;
  return {
    type: "burma-gameplay-voiceover-backup",
    version: 1,
    exportedAt: typeof record['exportedAt'] === "string" ? record['exportedAt'] : "",
    projects,
    pronunciationDictionary: record['pronunciationDictionary'],
  };
}
