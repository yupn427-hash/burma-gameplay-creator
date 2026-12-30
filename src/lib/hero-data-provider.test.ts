import { afterEach, describe, expect, it, vi } from "vitest";
import { clearHeroDataCacheForTests, getCodeBasedHeroEntry } from "./hero-data-provider";

const signal = new AbortController().signal;

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearHeroDataCacheForTests();
});

describe("code-based Hero Encyclopedia providers", () => {
  it("builds a Dota 2 profile from OpenDota structured data without an AI request", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/heroes.json") || url.endsWith("/heroes")) {
        return jsonResponse([{ id: 1, name: "npc_dota_hero_antimage", localized_name: "Anti-Mage", primary_attr: "agi", attack_type: "Melee", roles: ["Carry", "Escape"] }, { id: 2, name: "npc_dota_hero_axe", localized_name: "Axe", primary_attr: "str", attack_type: "Melee", roles: ["Initiator"] }]);
      }
      if (url.endsWith("/hero_abilities.json")) {
        return jsonResponse({ npc_dota_hero_antimage: { abilities: ["antimage_mana_break", "generic_hidden"] } });
      }
      if (url.endsWith("/abilities.json")) {
        return jsonResponse({ antimage_mana_break: { dname: "Mana Break", desc: "Burns the target's mana.", lore: "Anti-Mage's attacks burn mana." } });
      }
      if (url.endsWith("/items.json")) {
        return jsonResponse({ blink: { id: 1, dname: "Blink Dagger" } });
      }
      if (url.endsWith("/itemPopularity")) {
        return jsonResponse({ start_game_items: { "1": 12 }, early_game_items: {}, mid_game_items: {}, late_game_items: {} });
      }
      if (url.endsWith("/matchups")) {
        return jsonResponse([{ hero_id: 2, games_played: 200, wins: 100 }]);
      }
      return jsonResponse({ error: "unexpected URL" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const entry = await getCodeBasedHeroEntry("Dota 2", "Anti-Mage", "en", signal);

    expect(entry.hero).toBe("Anti-Mage");
    expect(entry.role).toContain("Carry");
    expect(entry.skills).toHaveLength(1);
    expect(entry.skills[0].name).toBe("Mana Break");
    expect(entry.buildItems[0].name).toBe("Blink Dagger");
    expect(entry.matchupDetails[0].opponentHero).toBeTruthy();
    expect(entry.sources.some((item) => item.url.includes("dotaconstants"))).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("falls back to OpenDota when the constants CDN is unavailable", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("cdn.jsdelivr.net")) return jsonResponse({ error: "cdn down" }, 503);
      if (url.endsWith("/heroes")) {
        return jsonResponse([{ id: 2, name: "npc_dota_hero_axe", localized_name: "Axe", primary_attr: "str", attack_type: "Melee", roles: ["Initiator"] }]);
      }
      if (url.endsWith("/constants/hero_abilities")) return jsonResponse({ npc_dota_hero_axe: { abilities: ["axe_berserkers_call"] } });
      if (url.endsWith("/constants/abilities")) return jsonResponse({ axe_berserkers_call: { dname: "Berserker's Call", desc: "Taunts nearby enemies." } });
      if (url.endsWith("/constants/items")) return jsonResponse({});
      return jsonResponse({ error: "unexpected URL" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const entry = await getCodeBasedHeroEntry("Dota 2", "Axe", "en", signal);
    expect(entry.hero).toBe("Axe");
    expect(entry.skills[0].name).toBe("Berserker's Call");
  });

  it("uses MLBBDex hero, measured build and counter endpoints with source attribution", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/v1/heroes")) {
        return jsonResponse({
          data: [
            { slug: "layla", name: "Layla", roles: ["Marksman"], lanes: ["Gold"] },
            { slug: "miya", name: "Miya", roles: ["Marksman"], lanes: ["Gold"] },
          ],
          source: { name: "Mobile Legends Wiki", url: "https://mobilelegends.fandom.com", license: "CC BY-SA" },
        });
      }
      if (url.endsWith("/api/v1/heroes/layla")) {
        return jsonResponse({
          data: {
            slug: "layla",
            name: "Layla",
            title: "Energy Gunner",
            roles: ["Marksman"],
            lanes: ["Gold"],
            ratings: { difficulty: 2 },
            images: { portrait: "/visuels/heros/layla/portrait.webp" },
            skills: [{ name: "Malefic Gun", description: "A ranged basic attack passive." }],
            analysis: { strengths: ["Long range"], weaknesses: ["Low mobility"], strongAgainst: ["Miya"], weakAgainst: [] },
          },
          source: { name: "Mobile Legends Wiki", url: "https://mobilelegends.fandom.com", license: "CC BY-SA" },
        });
      }
      if (url.endsWith("/api/v1/heroes/layla/builds")) {
        return jsonResponse({ data: { Gold: { Mythic: [{ items: ["Swift Boots", "Berserker's Fury"], pickRate: 0.3, winRate: 0.55 }] } } });
      }
      if (url.endsWith("/api/v1/heroes/layla/counters")) {
        return jsonResponse({ data: { Mythic: { strong: [{ slug: "miya", advantage: 0.04 }], weak: [] } } });
      }
      return jsonResponse({ error: "unexpected URL" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const entry = await getCodeBasedHeroEntry("MLBB", "Layla", "en", signal);

    expect(entry.hero).toBe("Layla");
    expect(entry.heroImageUrl).toBe("https://mlbbdex.com/visuels/heros/layla/portrait.webp");
    expect(entry.skills[0].name).toBe("Malefic Gun");
    expect(entry.buildItems.map((item) => item.name)).toEqual(["Swift Boots", "Berserker's Fury"]);
    expect(entry.matchupDetails[0].opponentHero).toBe("Miya");
    expect(entry.matchupDetails[0].evidenceLevel).toBe("secondary");
    expect(entry.sources.some((item) => item.url.includes("mlbbdex.com/en/api-doc"))).toBe(true);
  });

  it("returns only verified Honor of Kings Global registry entries and does not invent skill or build data", async () => {
    const entry = await getCodeBasedHeroEntry("Honor of Kings", "Xiao Qiao", "en", signal);

    expect(entry.hero).toBe("Xiao Qiao");
    expect(entry.sources[0].url).toContain("world.honorofkings.com");
    expect(entry.skills).toEqual([]);
    expect(entry.buildItems).toEqual([]);
    expect(entry.patchHistory).toEqual([]);
  });

  it("rejects a hero that is not in the verified Honor of Kings Global registry", async () => {
    await expect(getCodeBasedHeroEntry("Honor of Kings", "Imaginary Hero", "en", signal)).rejects.toThrow(/verified Honor of Kings Global registry/);
  });
});
