export type CreatorPreferences = {
  language: "my" | "en";
  game: string;
  tone: "funny" | "competitive" | "professional" | "friendly";
  theme: "dark" | "light";
  accent: "lime" | "cyan" | "violet";
  density: "comfortable" | "compact";
  motion: boolean;
  reminders: boolean;
  usageAlerts: boolean;
};
export const CREATOR_PREFERENCES_KEY = "bgc.creator.preferences.v1";
export function getCreatorPreferences(): CreatorPreferences {
  const defaults: CreatorPreferences = { language: "my", game: "", tone: "competitive", theme: "dark", accent: "lime", density: "comfortable", motion: true, reminders: false, usageAlerts: true };
  if (typeof window === "undefined") return defaults;
  try { return { ...defaults, ...JSON.parse(window.localStorage.getItem(CREATOR_PREFERENCES_KEY) ?? "{}") }; } catch { return defaults; }
}
export function getPreferredLanguage(): "my" | "en" { return getCreatorPreferences().language; }
export function getPreferredGame(): string { return getCreatorPreferences().game; }

export function setPreferredLanguage(language: "my" | "en") {
  if (typeof window === "undefined") return;
  const current = getCreatorPreferences();
  window.localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify({ ...current, language }));
  window.dispatchEvent(new Event("bgc-language-change"));
}
