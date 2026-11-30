import { createFileRoute } from "@tanstack/react-router";
import { readSession, saveSession, tiktokEnv, validAccessToken } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/analyzer")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const signal = request.signal;
        try {
          const env = tiktokEnv(request);
          const session = await readSession(request);
          if (!session) return Response.json({ error: "TikTok အကောင့်ကို အရင် Login ဝင်ပြီး ချိတ်ဆက်ပါ။" }, { status: 401 });
          const token = await validAccessToken(session.id, session.token, env, signal);
          const scopes = token.scope.split(",").map((scope) => scope.trim());
          const missing = ["user.info.basic", "user.info.profile", "user.info.stats"].filter((scope) => !scopes.includes(scope));
          if (missing.length) {
            return Response.json({
              error: "Profile နှင့် Statistics ကြည့်ရှုခွင့် မရသေးပါ။ TikTok အကောင့်ကို ပြန်ချိတ်ဆက်ပြီး ခွင့်ပြုချက်များ ပေးပါ။",
              missingScopes: missing,
            }, { status: 403 });
          }
          const fields = "open_id,display_name,avatar_url,is_verified,follower_count,following_count,likes_count,video_count";
          const response = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=${fields}`, {
            headers: { Authorization: `Bearer ${token.access_token}`, "Cache-Control": "no-store" },
            signal,
          });
          const payload = await response.json() as {
            data?: { user?: {
              open_id?: string; display_name?: string; avatar_url?: string; is_verified?: boolean;
              follower_count?: number; following_count?: number; likes_count?: number; video_count?: number;
            } };
            error?: { code?: string; message?: string };
          };
          if (!response.ok || payload.error?.code !== "ok" || !payload.data?.user) {
            console.error("TikTok analyzer API failed", payload.error?.code);
            return Response.json({ error: payload.error?.message ?? "TikTok Profile Statistics ရယူ၍ မရပါ။ ခွင့်ပြုချက်နှင့် App Review အခြေအနေကို စစ်ဆေးပါ။" }, { status: 502 });
          }
          if (signal.aborted) return new Response(null, { status: 499 });
          await saveSession(session.id, token, env, signal);
          const user = payload.data.user;
          return Response.json({
            profile: {
              displayName: user.display_name ?? session.token.display_name ?? "TikTok Creator",
              avatarUrl: user.avatar_url ?? session.token.avatar_url ?? null,
              verified: user.is_verified ?? false,
            },
            stats: {
              followers: user.follower_count ?? null,
              following: user.following_count ?? null,
              likes: user.likes_count ?? null,
              videos: user.video_count ?? null,
            },
            source: "TikTok Display API",
            fetchedAt: new Date().toISOString(),
          }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          console.error("TikTok analyzer error", error);
          return Response.json({ error: error instanceof Error ? error.message : "TikTok data ရယူ၍ မရပါ။" }, { status: 500 });
        }
      },
    },
  },
});
