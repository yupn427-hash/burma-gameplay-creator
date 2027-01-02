export type CreatorPreferences = {
  language: "my" | "en";
  game: string;
  tone: "funny" | "competitive" | "professional" | "friendly";
  theme: "dark" | "light";
  accent: "lime" | "cyan" | "violet";
  reminders: boolean;
};
export const CREATOR_PREFERENCES_KEY = "bgc.creator.preferences.v1";

const DEFAULT_PREFERENCES: CreatorPreferences = {
  language: "my", game: "", tone: "competitive", theme: "dark",
  accent: "lime", reminders: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && allowed.includes(value as T) ? value as T : fallback;
}

export function getCreatorPreferences(): CreatorPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(CREATOR_PREFERENCES_KEY) ?? "{}");
    if (!isRecord(parsed)) return { ...DEFAULT_PREFERENCES };
    return {
      language: oneOf(parsed['language'], ["my", "en"], DEFAULT_PREFERENCES.language),
      game: typeof parsed['game'] === "string" ? parsed['game'] : DEFAULT_PREFERENCES.game,
      tone: oneOf(parsed['tone'], ["funny", "competitive", "professional", "friendly"], DEFAULT_PREFERENCES.tone),
      theme: oneOf(parsed['theme'], ["dark", "light"], DEFAULT_PREFERENCES.theme),
      accent: oneOf(parsed['accent'], ["lime", "cyan", "violet"], DEFAULT_PREFERENCES.accent),
      reminders: typeof parsed['reminders'] === "boolean" ? parsed['reminders'] : DEFAULT_PREFERENCES.reminders,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}
export function getPreferredLanguage(): "my" | "en" { return getCreatorPreferences().language; }
export function getPreferredGame(): string { return getCreatorPreferences().game; }

export function setPreferredLanguage(language: "my" | "en") {
  if (typeof window === "undefined") return;
  const current = getCreatorPreferences();
  window.localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify({ ...current, language }));
  window.dispatchEvent(new Event("bgc-language-change"));
}
