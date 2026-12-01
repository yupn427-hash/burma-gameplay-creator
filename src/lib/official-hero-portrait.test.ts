import { describe, expect, it, vi } from "vitest";
import { resolveOfficialHeroPortrait } from "./official-hero-portrait";

describe("official hero portrait resolver", () => {
  it("resolves Dota 2 portraits only after an exact Valve roster name match", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      result: { data: { heroes: [
        { name: "npc_dota_hero_axe", name_loc: "Axe" },
        { name: "npc_dota_hero_lina", name_loc: "Lina" },
      ] } },
    }), { status: 200 }));
    await expect(resolveOfficialHeroPortrait("Dota 2", "Axe", fetcher))
      .resolves.toBe("https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/axe.png");
    await expect(resolveOfficialHeroPortrait("Dota 2", "Axe the Unverified", fetcher)).resolves.toBe("");
  });

  it("resolves League of Legends portraits only after an exact Riot Data Dragon champion match", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(["16.23.1", "16.22.1"]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          Aatrox: { id: "Aatrox", name: "Aatrox", image: { full: "Aatrox.png" } },
          Ahri: { id: "Ahri", name: "Ahri", image: { full: "Ahri.png" } },
        },
      }), { status: 200 }));
    await expect(resolveOfficialHeroPortrait("League of Legends", "Aatrox", fetcher))
      .resolves.toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/Aatrox.png");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects unknown League of Legends champions and malformed Data Dragon assets", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(["16.23.1"]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { Aatrox: { id: "Aatrox", name: "Aatrox", image: { full: "https://bad.example/portrait.png" } } },
      }), { status: 200 }));
    await expect(resolveOfficialHeroPortrait("LoL", "Aatrox", fetcher)).resolves.toBe("");
    const unknownFetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(["16.23.1"]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: {} }), { status: 200 }));
    await expect(resolveOfficialHeroPortrait("LoL", "Unknown Champion", unknownFetcher)).resolves.toBe("");
  });

  it("resolves Ying from her individually verified official portrait asset", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      "<h1>Champion Details YING</h1>",
      { status: 200, headers: { "content-type": "text/html" } },
    ));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Ying", fetcher))
      .resolves.toBe("https://world.honorofkings.com/zlkdatasys/ip/hero/en/image/20230228/16775748504389.png");
    expect(fetcher).toHaveBeenCalledWith(
      "https://world.honorofkings.com/zlkdatasys/ip/hero/en/538.html",
      expect.any(Object),
    );
  });
  it("resolves Honor of Kings only from an individually checked official registry entry and labelled official image", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      '<h1>Champion Details LIAN PO</h1><img alt="HERO DATA-LIAN PO" src="/zlkdatasys/ip/hero/en/image/20261129/portrait.png">',
      { status: 200, headers: { "content-type": "text/html" } },
    ));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Lian Po", fetcher))
      .resolves.toBe("https://world.honorofkings.com/zlkdatasys/ip/hero/en/image/20261129/portrait.png");
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Unlisted Hero", fetcher)).resolves.toBe("");
  });

  it("resolves Honor of Kings portraits from lazy-loaded official image anchors", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      '<h1>Champion Details LIAN PO</h1><a href="/zlkdatasys/ip/hero/en/image/20230228/16775746909781.png"><img alt="HERO DATA-LIAN PO" data-original="data:image/gif;base64,placeholder"></a>',
      { status: 200, headers: { "content-type": "text/html" } },
    ));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Lian Po", fetcher))
      .resolves.toBe("https://world.honorofkings.com/zlkdatasys/ip/hero/en/image/20230228/16775746909781.png");
  });

  it("resolves MLBB portraits only from a hero-specific official Moonton page", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      '<html><h1>Kalea</h1><img alt="painting" src="https://www.mobilelegends.com/assets/kalea.png"></html>',
      { status: 200, headers: { "content-type": "text/html" } },
    ));
    const sources = [{ title: "Mobile Legends: Bang Bang - Kalea", url: "https://www.mobilelegends.com/en/hero/35" }];
    await expect(resolveOfficialHeroPortrait("Mobile Legends: Bang Bang", "Kalea", fetcher, sources))
      .resolves.toBe("https://www.mobilelegends.com/assets/kalea.png");
  });

  it("rejects MLBB pages that do not identify the requested hero or are not official", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      '<html><h1>Claude</h1><img alt="painting" src="https://www.mobilelegends.com/assets/claude.png"></html>',
      { status: 200 },
    ));
    await expect(resolveOfficialHeroPortrait("MLBB", "Kalea", fetcher, [
      { title: "Kalea", url: "https://www.mobilelegends.com/en/hero/35" },
    ])).resolves.toBe("");
    await expect(resolveOfficialHeroPortrait("MLBB", "Claude", fetcher, [
      { title: "Claude", url: "https://mobilelegends.com.attacker.example/en/hero/35" },
    ])).resolves.toBe("");
  });

  it("does not use AI or search image candidates for unsupported games", async () => {
    const fetcher = vi.fn();
    await expect(resolveOfficialHeroPortrait("Mobile Legends: Bang Bang", "Claude", fetcher)).resolves.toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails closed when the official source cannot be reached or has no matching image", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("<h1>Different Hero</h1>", { status: 200 }));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Lian Po", fetcher)).resolves.toBe("");
  });
});
