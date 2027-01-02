import { describe, expect, it, vi } from "vitest";
import { resolveOfficialHeroPortrait } from "./official-hero-portrait";

describe("official hero portrait resolver", () => {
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

  it("does not fetch portraits for any game other than Honor of Kings", async () => {
    const fetcher = vi.fn();
    await expect(resolveOfficialHeroPortrait("Some Other Game", "Lian Po", fetcher)).resolves.toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fails closed when the official source cannot be reached or has no matching image", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("<h1>Different Hero</h1>", { status: 200 }));
    await expect(resolveOfficialHeroPortrait("Honor of Kings", "Lian Po", fetcher)).resolves.toBe("");
  });
});
