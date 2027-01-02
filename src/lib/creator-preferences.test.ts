import { beforeEach, describe, expect, it } from "vitest";
import { CREATOR_PREFERENCES_KEY, getCreatorPreferences } from "./creator-preferences";

describe("creator preferences", () => {
  beforeEach(() => localStorage.clear());

  it("returns defaults when no preferences have been saved", () => {
    expect(getCreatorPreferences()).toEqual({
      language: "my", game: "", tone: "competitive", theme: "dark",
      accent: "lime", reminders: false,
    });
  });

  it("falls back safely when stored JSON is malformed or not an object", () => {
    localStorage.setItem(CREATOR_PREFERENCES_KEY, "{");
    expect(getCreatorPreferences().theme).toBe("dark");
    localStorage.setItem(CREATOR_PREFERENCES_KEY, "null");
    expect(getCreatorPreferences().language).toBe("my");
    localStorage.setItem(CREATOR_PREFERENCES_KEY, "[]");
    expect(getCreatorPreferences().accent).toBe("lime");
  });

  it("rejects invalid values per field while preserving valid saved preferences", () => {
    localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify({
      language: "fr", game: 42, tone: "aggressive", theme: "neon",
      accent: "red", reminders: true,
    }));

    expect(getCreatorPreferences()).toEqual({
      language: "my", game: "", tone: "competitive", theme: "dark",
      accent: "lime", reminders: true,
    });
  });

  it("retains a complete valid preference object", () => {
    const preferences = {
      language: "en", game: "Honor of Kings", tone: "friendly",
      theme: "light", accent: "cyan", reminders: true,
    };
    localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify(preferences));
    expect(getCreatorPreferences()).toEqual(preferences);
  });
});
