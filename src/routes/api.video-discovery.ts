import { createFileRoute } from "@tanstack/react-router";

type Game = "mlbb" | "hok" | "aov" | "wildrift" | "pokemonunite" | "lol" | "dota2";
const GAMES: Record<Game, string> = {
  mlbb: "Mobile Legends Bang Bang",
  hok: "Honor of Kings",
  aov: "Arena of Valor",
  wildrift: "League of Legends Wild Rift",
  pokemonunite: "Pokemon Unite",
  lol: "League of Legends",
  dota2: "Dota 2",
};
type Category = "highlight" | "ranked" | "comeback" | "guide" | "teamfight";
type DiscoveryVideo = {
  id: string;
  game: Game;
  gameLabel: string;
  title: string;
  creator: string;
  description: string;
  thumbnail: string;
  sourceUrl: string;
  category: Category;
  categoryLabel: string;
  confidence: number;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  viralScore: number;
  duration: string;
};

type WorkerEnv = {
  YOUTUBE_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: WorkerEnv } } };

const CATEGORY_LABELS: Record<Category, string> = {
  highlight: "Highlight / Montage",
  ranked: "Ranked / Full Match",
  comeback: "Comeback / Clutch",
  guide: "Hero Guide / Build",
  teamfight: "Team Fight / Esports",
};

function classify(title: string, description: string): { category: Category; confidence: number } {
  const text = `${title} ${description}`.toLowerCase();
  const rules: Array<{ category: Category; terms: string[]; weight: number }> = [
    { category: "guide", terms: ["guide", "tutorial", "build", "emblem", "combo", "tips", "how to", "best item"], weight: 0.84 },
    { category: "comeback", terms: ["comeback", "clutch", "comeback win", "comeback gameplay", "steal lord", "base defense"], weight: 0.88 },
    { category: "teamfight", terms: ["team fight", "teamfight", "esports", "tournament", "pro league", "5v5", "scrim"], weight: 0.86 },
    { category: "ranked", terms: ["ranked", "mythic", "immortal", "grandmaster", "full match", "solo queue", "rank game"], weight: 0.83 },
    { category: "highlight", terms: ["highlight", "montage", "pentakill", "maniac", "savage", "best moments", "outplay"], weight: 0.82 },
  ];
  for (const rule of rules) {
    if (rule.terms.some(term => text.includes(term))) return { category: rule.category, confidence: rule.weight };
  }
  return { category: "highlight", confidence: 0.42 };
}

function durationLabel(value: string): string {
  const match = value.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return "";
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return [hours, minutes, seconds].map((part, index) => index === 0 && !part ? "" : String(part).padStart(index ? 2 : 1, "0")).filter(Boolean).join(":");
}

function envFrom(request: Request): WorkerEnv {
  return (request as RuntimeRequest).runtime?.cloudflare?.env ?? {};
}

async function readCache(env: WorkerEnv, cacheKey: string, signal?: AbortSignal): Promise<DiscoveryVideo[] | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const url = new URL("/rest/v1/moba_video_discovery_cache", env.SUPABASE_URL);
  url.searchParams.set("select", "payload,fetched_at");
  url.searchParams.set("cache_key", `eq.${cacheKey}`);
  url.searchParams.set("limit", "1");
  const response = await fetch(url, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }, signal });
  if (!response.ok) return null;
  const rows = await response.json() as Array<{ payload: DiscoveryVideo[]; fetched_at: string }>;
  const row = rows[0];
  if (!row || Date.now() - new Date(row.fetched_at).getTime() > 6 * 60 * 60 * 1000) return null;
  return Array.isArray(row.payload) ? row.payload : null;
}

async function writeCache(env: WorkerEnv, cacheKey: string, videos: DiscoveryVideo[], signal?: AbortSignal): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const response = await fetch(new URL("/rest/v1/moba_video_discovery_cache", env.SUPABASE_URL), {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({ cache_key: cacheKey, payload: videos, fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    signal,
  });
  if (!response.ok) console.error("MOBA video cache write failed", response.status);
}

async function discoverVideos(apiKey: string, game: Game, hero: string, signal?: AbortSignal): Promise<DiscoveryVideo[]> {
  const gameLabel = GAMES[game];
  const search = new URL("https://www.googleapis.com/youtube/v3/search");
  search.searchParams.set("part", "snippet");
  search.searchParams.set("type", "video");
  search.searchParams.set("videoEmbeddable", "true");
  search.searchParams.set("videoSyndicated", "true");
  search.searchParams.set("safeSearch", "strict");
  search.searchParams.set("order", hero ? "relevance" : "viewCount");
  search.searchParams.set("maxResults", "25");
  search.searchParams.set("q", `${gameLabel} ${hero ? `${hero} ` : ""}gameplay`);
  search.searchParams.set("relevanceLanguage", "en");
  search.searchParams.set("publishedAfter", new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString());
  search.searchParams.set("key", apiKey);
  const searchResponse = await fetch(search, { headers: { "Cache-Control": "no-store" }, signal });
  const searchData = await searchResponse.json() as {
    items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; description?: string; channelTitle?: string; publishedAt?: string; thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } } } }>;
    error?: { message?: string };
  };
  if (!searchResponse.ok) throw new Error(searchData.error?.message ?? "YouTube video search failed");
  const ids = (searchData.items ?? []).map(item => item.id?.videoId).filter((id): id is string => Boolean(id));
  if (!ids.length) return [];
  const details = new URL("https://www.googleapis.com/youtube/v3/videos");
  details.searchParams.set("part", "snippet,statistics,contentDetails,status");
  details.searchParams.set("id", ids.join(","));
  details.searchParams.set("key", apiKey);
  const detailsResponse = await fetch(details, { headers: { "Cache-Control": "no-store" }, signal });
  const detailsData = await detailsResponse.json() as {
    items?: Array<{
      id: string; snippet?: { title?: string; description?: string; channelTitle?: string; publishedAt?: string; thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } } };
      statistics?: { viewCount?: string; likeCount?: string; commentCount?: string }; contentDetails?: { duration?: string };
      status?: { embeddable?: boolean; privacyStatus?: string };
    }>;
    error?: { message?: string };
  };
  if (!detailsResponse.ok) throw new Error(detailsData.error?.message ?? "YouTube video details failed");
  return (detailsData.items ?? [])
    .filter(item => item.status?.embeddable === true && item.status.privacyStatus === "public")
    .map(item => {
      const title = item.snippet?.title ?? "MOBA gameplay";
      const description = item.snippet?.description ?? "";
      const result = classify(title, description);
      const views = Number(item.statistics?.viewCount ?? 0);
      const likes = Number(item.statistics?.likeCount ?? 0);
      const comments = Number(item.statistics?.commentCount ?? 0);
      const publishedAt = item.snippet?.publishedAt ?? "";
      const ageDays = publishedAt ? Math.max(0, (Date.now() - new Date(publishedAt).getTime()) / 86400000) : 365;
      // Estimated score based on public reach, engagement and freshness; not an official platform score.
      const reachScore = Math.min(60, Math.log10(views + 1) * 8);
      const engagementScore = Math.min(20, ((likes + comments) / Math.max(views, 1)) * 500);
      const freshnessScore = 20 * Math.exp(-ageDays / 60);
      const viralScore = Math.round((reachScore + engagementScore + freshnessScore) * 10) / 10;
      return {
        id: item.id, game, gameLabel, title, creator: item.snippet?.channelTitle ?? "YouTube Creator",
        description: description.slice(0, 360),
        thumbnail: item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? "",
        sourceUrl: `https://www.youtube.com/watch?v=${item.id}`,
        category: result.category, categoryLabel: CATEGORY_LABELS[result.category], confidence: result.confidence,
        publishedAt, views, likes, comments, viralScore,
        duration: durationLabel(item.contentDetails?.duration ?? ""),
      };
    })
    .filter(video => video.confidence >= 0.8)
    .sort((a, b) => b.viralScore - a.viralScore);
}

export const Route = createFileRoute("/api/video-discovery")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const signal = request.signal;
        const url = new URL(request.url);
        const requestedGame = url.searchParams.get("game") ?? "all";
        const validGames = Object.keys(GAMES) as Game[];
        if (requestedGame !== "all" && !validGames.includes(requestedGame as Game)) {
          return Response.json({ error: "Invalid game filter" }, { status: 400 });
        }
        const hero = (url.searchParams.get("hero") ?? "").trim().replace(/\s+/g, " ").slice(0, 50);
        if (url.searchParams.get("hero") && !hero) return Response.json({ error: "Invalid hero search" }, { status: 400 });
        const env = envFrom(request);
        const games: Game[] = requestedGame === "all" ? validGames : [requestedGame as Game];
        const heroKey = hero.toLocaleLowerCase().replace(/[^a-z0-9\u1000-\u109f]+/g, "-").slice(0, 50);
        const cacheKey = `youtube-moba-v4-${games.join("-")}-hero-${heroKey || "any"}`;
        let cached: DiscoveryVideo[] | null = null;
        try { cached = await readCache(env, cacheKey, signal); }
        catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          throw error;
        }
        if (cached) return Response.json({ videos: cached, source: "youtube-data-api", cached: true, fetchedAt: new Date().toISOString() }, { headers: { "Cache-Control": "private, max-age=300" } });
        if (!env.YOUTUBE_API_KEY) {
          return Response.json({
            videos: [], source: "youtube-data-api", configured: false,
            message: "Live Video Discovery ဖွင့်ရန် Cloudflare Worker Secret တွင် YOUTUBE_API_KEY ထည့်ရန်လိုအပ်ပါသည်။",
          }, { headers: { "Cache-Control": "no-store" } });
        }
        try {
          const batches = await Promise.all(games.map(game => discoverVideos(env.YOUTUBE_API_KEY!, game, hero, signal)));
          const videos = batches.flat().sort((a, b) => b.viralScore - a.viralScore).slice(0, 60);
          if (signal.aborted) return new Response(null, { status: 499 });
          await writeCache(env, cacheKey, videos, signal);
          return Response.json({ videos, source: "youtube-data-api", cached: false, fetchedAt: new Date().toISOString() }, { headers: { "Cache-Control": "private, max-age=300" } });
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          console.error("MOBA video discovery failed", error);
          return Response.json({
            videos: [], source: "youtube-data-api",
            message: error instanceof Error ? error.message : "Video Discovery မအောင်မြင်ပါ။",
          }, { status: 502, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
