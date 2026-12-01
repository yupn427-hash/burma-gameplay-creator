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

  it("resolves Honor of Kings only from an individually checked official registry entry and labelled official image", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(
      '<h1>Champion Details LIAN PO</h1><img alt="HERO DATA-LIAN PO" src="/zlkdatasys/ip/hero/en/image/20261129/portrait.png">',
      { status: 200, headers: { "content-type": "text/html" } },
    ));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Lian Po", fetcher))
      .resolves.toBe("https://world.honorofkings.com/zlkdatasys/ip/hero/en/image/20261129/portrait.png");
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Unlisted Hero", fetcher)).resolves.toBe("");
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
