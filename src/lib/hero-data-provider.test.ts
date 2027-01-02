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

describe("code-based Honor of Kings Hero Encyclopedia provider", () => {
  it("builds a full Honor of Kings profile with Burmese labels from structured data", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://hokmeta.com/api/heroes.json") {
        return jsonResponse([{
          slug: "xiao-qiao", name: "Xiao Qiao", roles: "Mage", lane: "Mid Lane", difficulty: "Medium",
          tier: "S", winRate: 48.22, pickRate: 1.67, banRate: 0.27, tencentId: 106, dataUpdated: "2026-09-21",
          heroCover: "https://camp.honorofkings.com/cover.jpg",
          skills: [
            { slot: "passive", name: "Encouraging Thoughts", description: "Hitting enemies increases Movement Speed.", icon: "https://camp.honorofkings.com/10610.png", cooldown: "1s" },
            { slot: "ultimate", name: "Starry Night", description: "Summons meteors.", cooldown: "40s" },
          ],
          build: [{ slot: 1, name: "Insatiable Tome", icon: "https://camp.honorofkings.com/1240.png", description: "MATK +160" }],
          arcana: ["Lvl 5: Nightmare"], spells: ["Flash"],
          counters: ["Ukyo Tachibana"], counteredBy: ["Liu Bei"],
          patchHistory: [{ seasonName: "S7", publishedAt: "2024-12-12T01:44:36Z", tag: "Stat Buffs", change: "Reduced Skill 1 CD" }],
        }]);
      }
      return jsonResponse({ error: "unexpected URL" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const my = await getCodeBasedHeroEntry("Honor of Kings", "Xiao Qiao", "my", signal);
    expect(my.hero).toBe("Xiao Qiao");
    expect(my.overview).toContain("Mid Lane (အလယ်လမ်း)");
    expect(my.role).toContain("Mage (မှော်ပညာရှင်)");
    expect(my.difficulty).toContain("အလယ်အလတ်");
    expect(my.skills).toHaveLength(2);
    expect(my.skills[0].type).toContain("Passive");
    expect(my.buildItems[0].name).toBe("Insatiable Tome");
    expect(my.counters).toEqual(["Ukyo Tachibana"]);
    expect(my.threats).toEqual(["Liu Bei"]);
    expect(my.matchupDetails).toHaveLength(2);
    expect(my.sources.some((item) => item.url.includes("world.honorofkings.com"))).toBe(true);
    expect(my.sources.some((item) => item.url.includes("hokmeta.com"))).toBe(true);

    const en = await getCodeBasedHeroEntry("Honor of Kings", "Xiao Qiao", "en", signal);
    expect(en.overview).toContain("Mid Lane");
    expect(en.overview).not.toContain("အလယ်လမ်း");
    expect(en.difficulty).toBe("Medium");
  });

  it("falls back to the verified registry when HoK structured data is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "down" }, 503)));
    const entry = await getCodeBasedHeroEntry("Honor of Kings", "Xiao Qiao", "en", signal);
    expect(entry.hero).toBe("Xiao Qiao");
    expect(entry.sources[0].url).toContain("world.honorofkings.com");
    expect(entry.skills).toEqual([]);
  });

  it("rejects any game other than Honor of Kings Global without fetching", async () => {
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getCodeBasedHeroEntry("Some Other Game", "Xiao Qiao", "en", signal)).rejects.toThrow(/Honor of Kings Global/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a hero that is not in Honor of Kings Global", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse([{ slug: "xiao-qiao", name: "Xiao Qiao", tencentId: 106 }])));
    await expect(getCodeBasedHeroEntry("Honor of Kings", "Imaginary Hero", "en", signal)).rejects.toThrow(/not found in Honor of Kings Global/);
  });
});
