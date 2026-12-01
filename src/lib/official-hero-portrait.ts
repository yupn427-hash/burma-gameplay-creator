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
      // Prefer the individually checked publisher image when available.
      if (entry.portraitUrl) {
        try {
          const portrait = new URL(entry.portraitUrl);
          if (portrait.protocol === "https:" && portrait.hostname === "world.honorofkings.com" &&
            portrait.pathname.startsWith("/zlkdatasys/ip/hero/en/image/") &&
            /\.(png|webp|jpe?g)$/i.test(portrait.pathname)) return portrait.toString();
        } catch {
          // Fall through to the labelled-image parser.
        }
      }

      // The live HoK portal lazy-loads some artwork and may expose the
      // portrait as the enclosing anchor's href rather than img.src. Accept
      // only the publisher-labelled HERO DATA image and official image path.
      const imageTags = html.match(/<img\b[^>]*>/gi) ?? [];
      const imageSources: string[] = [];
      for (const tag of imageTags) {
        if (!/alt=["'][^"']*hero\s*data[^"']*["']/i.test(tag)) continue;
        const attributes = [
          /\bsrc=["']([^"']+)["']/i,
          /\bdata-src=["']([^"']+)["']/i,
          /\bdata-original=["']([^"']+)["']/i,
          /\bdata-lazy-src=["']([^"']+)["']/i,
          /\bdata-echo=["']([^"']+)["']/i,
          /\bdata-url=["']([^"']+)["']/i,
        ];
        for (const pattern of attributes) {
          const source = tag.match(pattern)?.[1];
          if (source) imageSources.push(source);
        }
        const srcset = tag.match(/\bsrcset=["']([^"']+)["']/i)?.[1];
        if (srcset) {
          for (const candidate of srcset.split(",")) {
            const source = candidate.trim().split(/\s+/)[0];
            if (source) imageSources.push(source);
          }
        }

        // Some versions render the image URL only as an anchor around the image.
        const tagIndex = html.indexOf(tag);
        const anchorStart = html.lastIndexOf("<a", tagIndex);
        const anchorEnd = html.indexOf("</a>", tagIndex);
        if (anchorStart >= 0 && anchorEnd > tagIndex && anchorEnd - anchorStart < 3000) {
          const anchor = html.slice(anchorStart, anchorEnd + 4);
          const href = anchor.match(/\bhref=["']([^"']+)["']/i)?.[1];
          if (href) imageSources.push(href);
        }
      }

      for (const source of imageSources) {
        try {
          const url = new URL(source.replace(/&amp;/g, "&"), entry.url);
          if (url.protocol !== "https:" || url.hostname !== "world.honorofkings.com") continue;
          if (!/^\/zlkdatasys\/ip\/hero\/en\/image\//.test(url.pathname)) continue;
          if (!/\.(?:png|webp|jpe?g)$/i.test(url.pathname)) continue;
          return url.toString();
        } catch {
          continue;
        }
      }
      return "";
    } catch {
      return "";
    }
  }

  if (game === "league of legends" || game === "lol") {
    // Riot Data Dragon publishes the current patch roster and square champion assets.
    // Resolve the requested champion against the official roster before building its image URL.
    try {
      const versionsResponse = await fetcher("https://ddragon.leagueoflegends.com/api/versions.json", {
        headers: { Accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (!versionsResponse.ok || versionsResponse.status >= 300) return "";
      const versions = await versionsResponse.json() as unknown;
      if (!Array.isArray(versions) || typeof versions[0] !== "string" || !/^\d+\.\d+\.\d+$/.test(versions[0])) return "";
      const version = versions[0];

      const rosterResponse = await fetcher(
        `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`,
        {
          headers: { Accept: "application/json" },
          redirect: "manual",
          signal: AbortSignal.timeout(7000),
        },
      );
      if (!rosterResponse.ok || rosterResponse.status >= 300) return "";
      const payload = await rosterResponse.json() as {
        data?: Record<string, { id?: string; name?: string; image?: { full?: string } }>;
      };
      const champions = Object.values(payload.data ?? {});
      const match = champions.find((champion) =>
        typeof champion.name === "string" && normalize(champion.name) === hero &&
        typeof champion.id === "string" &&
        typeof champion.image?.full === "string",
      );
      if (!match?.id || !match.image?.full) return "";
      if (!/^[A-Za-z0-9]+$/.test(match.id) || match.image.full !== `${match.id}.png`) return "";
      return `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${match.image.full}`;
    } catch {
      return "";
    }
  }

  if (game === "mobile legends bang bang" || game === "mlbb" || game === "mobile legends") {
    // Use only a hero-specific page on Moonton's official site returned by search.
    // The page must identify this exact hero in a heading and label its portrait.
    const officialPage = officialSources.find((source) => {
      try {
        const url = new URL(source.url);
        return (url.hostname === "mobilelegends.com" || url.hostname === "www.mobilelegends.com") &&
          /^\/en\/hero\/\d+\/?$/.test(url.pathname);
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
      const headings = [...html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
        .map((match) => normalize((match[1] ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/gi, "&")));
      if (!headings.includes(hero)) return "";

      const imageTags = html.match(/<img\b[^>]*>/gi) ?? [];
      for (const tag of imageTags) {
        const alt = tag.match(/\balt=["']([^"']*)["']/i)?.[1] ?? "";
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
