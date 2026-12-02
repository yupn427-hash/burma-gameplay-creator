import { beforeEach, describe, expect, it } from "vitest";
import { CREATOR_PREFERENCES_KEY, getCreatorPreferences } from "./creator-preferences";

describe("creator preferences", () => {
  beforeEach(() => localStorage.clear());

  it("returns defaults when no preferences have been saved", () => {
    expect(getCreatorPreferences()).toEqual({
      language: "my", game: "", tone: "competitive", theme: "dark",
      accent: "lime", density: "comfortable", motion: true,
      reminders: false, usageAlerts: true,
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
      accent: "red", density: "huge", motion: "false",
      reminders: true, usageAlerts: false,
    }));

    expect(getCreatorPreferences()).toEqual({
      language: "my", game: "", tone: "competitive", theme: "dark",
      accent: "lime", density: "comfortable", motion: true,
      reminders: true, usageAlerts: false,
    });
  });

  it("retains a complete valid preference object", () => {
    const preferences = {
      language: "en", game: "Honor of Kings", tone: "friendly",
      theme: "light", accent: "cyan", density: "compact",
      motion: false, reminders: true, usageAlerts: false,
    };
    localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify(preferences));
    expect(getCreatorPreferences()).toEqual(preferences);
  });
});
