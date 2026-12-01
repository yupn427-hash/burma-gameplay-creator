import { findHokGlobalLoreEntry } from "./hok-global-lore-registry";

type FetchLike = typeof fetch;

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Resolve portraits only from publisher-controlled game data.
 * Unknown games and heroes without an exact official identity match fail closed.
 */
export async function resolveOfficialHeroPortrait(
  gameName: string,
  heroName: string,
  fetcher: FetchLike = fetch,
  officialSources: Array<{ title: string; url: string }> = [],
): Promise<string> {
  const game = normalize(gameName);
  const hero = normalize(heroName);

  if (game === "dota 2" || game === "dota2") {
    try {
      const response = await fetcher("https://www.dota2.com/datafeed/herolist?language=english", {
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok || response.status >= 300) return "";
      const payload = await response.json() as {
        result?: { data?: { heroes?: Array<{ name?: string; name_loc?: string }> } };
      };
      const match = payload.result?.data?.heroes?.find((item) =>
        typeof item.name === "string" &&
        item.name.startsWith("npc_dota_hero_") &&
        typeof item.name_loc === "string" &&
        normalize(item.name_loc) === hero,
      );
      if (!match?.name) return "";
      const slug = match.name.slice("npc_dota_hero_".length);
      if (!/^[a-z0-9_]+$/.test(slug)) return "";
      return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/${slug}.png`;
    } catch {
      return "";
    }
  }

  if (game.includes("honor of kings") || game === "hok") {
    const entry = findHokGlobalLoreEntry(heroName);
    if (!entry || !entry.url.startsWith("https://world.honorofkings.com/zlkdatasys/ip/hero/en/")) return "";
    try {
      const response = await fetcher(entry.url, {
        headers: { Accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok || response.status >= 300) return "";
      const html = await response.text();
      const titleText = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
      if (!titleText.toLowerCase().includes(entry.name.toLowerCase())) return "";

      // Only use the official portrait asset explicitly labelled as hero data.
      const imageTags = html.match(/<img\b[^>]*>/gi) ?? [];
      for (const tag of imageTags) {
        if (!/alt=["'][^"']*hero\s*data[^"']*["']/i.test(tag)) continue;
        const source = tag.match(/(?:src|data-src)=["']([^"']+)["']/i)?.[1];
        if (!source) continue;
        const url = new URL(source, entry.url);
        if (url.protocol !== "https:" || url.hostname !== "world.honorofkings.com") continue;
        if (!/^\/zlkdatasys\/ip\/hero\/en\/image\//.test(url.pathname)) continue;
        if (!/\.(?:png|webp|jpe?g)$/i.test(url.pathname)) continue;
        return url.toString();
      }
      return "";
    } catch {
      return "";
    }
  }

  if (game === "mobile legends bang bang" || game === "mlbb" || game === "mobile legends") {
    // Only accept an official, hero-specific Moonton page supplied by web
    // retrieval. The page itself must identify the requested hero in a heading
    // and expose its portrait as an image explicitly labelled "painting".
    const officialPage = officialSources.find((source) => {
      try {
        const url = new URL(source.url);
        return (url.hostname === "mobilelegends.com" || url.hostname === "www.mobilelegends.com") &&
          /^\\/en\\/hero\\/\\d+\\/?$/.test(url.pathname);
      } catch {
        return false;
      }
    });
    if (!officialPage) return "";
    try {
      const pageUrl = new URL(officialPage.url);
      const response = await fetcher(pageUrl.toString(), {
        headers: { Accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok || response.status >= 300) return "";
      const html = await response.text();
      const headings = [...html.matchAll(/<h[1-3]\\b[^>]*>([\\s\\S]*?)<\\/h[1-3]>/gi)]
        .map((match) => normalize((match[1] ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/gi, "&")));
      if (!headings.includes(hero)) return "";

      const imageTags = html.match(/<img\\b[^>]*>/gi) ?? [];
      for (const tag of imageTags) {
        const alt = tag.match(/\\balt=["']([^"']*)["']/i)?.[1] ?? "";
        if (normalize(alt) !== "painting") continue;
        const source = tag.match(/(?:src|data-src)=["']([^"']+)["']/i)?.[1];
        if (!source) continue;
        const imageUrl = new URL(source, pageUrl);
        if (imageUrl.protocol !== "https:" || imageUrl.username || imageUrl.password) continue;
        if (imageUrl.hostname === "localhost" || imageUrl.hostname.endsWith(".local")) continue;
        return imageUrl.toString();
      }
      return "";
    } catch {
      return "";
    }
  }

  return "";
}
