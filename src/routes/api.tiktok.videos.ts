import { createFileRoute } from "@tanstack/react-router";
import { readSession, saveSession, tiktokEnv, validAccessToken } from "@/lib/tiktok.server";

type TikTokVideo = {
  id: string;
  create_time?: number;
  cover_image_url?: string;
  share_url?: string;
  video_description?: string;
  duration?: number;
  title?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
};

type RuntimeEnv = ReturnType<typeof tiktokEnv> & {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

export const Route = createFileRoute("/api/tiktok/videos")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const signal = request.signal;
        try {
          const env = tiktokEnv(request) as RuntimeEnv;
          const session = await readSession(request);
          if (!session) {
            return Response.json({ error: "TikTok အကောင့်ကို အရင်ချိတ်ဆက်ပါ။" }, { status: 401 });
          }

          const scopes = session.token.scope.split(",").map((scope) => scope.trim());
          if (!scopes.includes("video.list")) {
            return Response.json({
              error: "TikTok public video စာရင်းကြည့်ရန် video.list ခွင့်ပြုချက် လိုအပ်ပါသည်။ Settings မှတစ်ဆင့် အကောင့်ကို ပြန်ချိတ်ဆက်ပါ။",
              requiredScope: "video.list",
            }, { status: 403 });
          }

          const authorization = request.headers.get("authorization");
          if (!authorization?.startsWith("Bearer ") || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
            return Response.json({ error: "App အကောင့်အတည်ပြုရန် လိုအပ်ပါသည်။ ပြန်ဝင်ပြီး ကြိုးစားပါ။" }, { status: 401 });
          }

          const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
          const authResponse = await fetch(new URL("/auth/v1/user", env.SUPABASE_URL), {
            headers: { apikey: serviceKey, Authorization: authorization, "Cache-Control": "no-store" },
            signal,
          });
          if (!authResponse.ok) {
            return Response.json({ error: "App အကောင့်အတည်ပြု၍ မရပါ။ ပြန်ဝင်ပြီး ကြိုးစားပါ။" }, { status: 401 });
          }
          const user = await authResponse.json() as { id?: string };
          if (!user.id) return Response.json({ error: "App အသုံးပြုသူ ID မရရှိပါ။" }, { status: 401 });

          const token = await validAccessToken(session.id, session.token, env, signal);
          const fields = [
            "id", "create_time", "cover_image_url", "share_url", "video_description",
            "duration", "title", "view_count", "like_count", "comment_count", "share_count",
          ].join(",");
          const videoResponse = await fetch(
            `https://open.tiktokapis.com/v2/video/list/?fields=${fields}`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token.access_token}`,
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              },
              body: JSON.stringify({ max_count: 20 }),
              signal,
            },
          );
          const payload = await videoResponse.json() as {
            data?: { videos?: TikTokVideo[]; cursor?: number; has_more?: boolean };
            error?: { code?: string; message?: string };
          };
          if (!videoResponse.ok || payload.error?.code !== "ok") {
            console.error("TikTok video list failed", payload.error?.code);
            return Response.json({
              error: payload.error?.message ?? "TikTok Video စာရင်းရယူ၍ မရပါ။ App Review နှင့် video.list ခွင့်ပြုချက်ကို စစ်ဆေးပါ။",
            }, { status: 502 });
          }

          const videos = (payload.data?.videos ?? []).filter((video) => video.id);
          const base = env.SUPABASE_URL.replace(/\/$/, "");
          const dbHeaders = {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          };

          const accountQuery = new URLSearchParams({
            select: "id",
            user_id: `eq.${user.id}`,
            limit: "1",
          });
          const accountResponse = await fetch(`${base}/rest/v1/tiktok_accounts?${accountQuery}`, {
            headers: dbHeaders,
            cache: "no-store",
            signal,
          });
          if (!accountResponse.ok) {
            return Response.json({ error: "TikTok Analytics အကောင့်မှတ်တမ်းကို ရယူ၍ မရပါ။" }, { status: 502 });
          }
          const accounts = await accountResponse.json() as Array<{ id: string }>;
          let accountId = accounts[0]?.id;

          if (!accountId) {
            const createAccount = await fetch(`${base}/rest/v1/tiktok_accounts`, {
              method: "POST",
              headers: { ...dbHeaders, Prefer: "return=representation" },
              body: JSON.stringify({
                user_id: user.id,
                username: token.display_name || "TikTok Creator",
              }),
              signal,
            });
            const created = await createAccount.json() as Array<{ id: string }>;
            if (!createAccount.ok || !created[0]?.id) {
              console.error("TikTok analytics account record failed", createAccount.status);
              return Response.json({ error: "TikTok Analytics အကောင့်မှတ်တမ်း သိမ်း၍ မရပါ။" }, { status: 502 });
            }
            accountId = created[0].id;
          }

          const recordedAt = new Date().toISOString();
          if (videos.length) {
            const snapshotResponse = await fetch(`${base}/rest/v1/tiktok_video_stats`, {
              method: "POST",
              headers: { ...dbHeaders, Prefer: "return=minimal" },
              body: JSON.stringify(videos.map((video) => ({
                user_id: user.id,
                account_id: accountId,
                video_url: video.share_url || `https://www.tiktok.com/video/${video.id}`,
                views: video.view_count ?? 0,
                likes: video.like_count ?? 0,
                comments: video.comment_count ?? 0,
                shares: video.share_count ?? 0,
                recorded_at: recordedAt,
              }))),
              signal,
            });
            if (!snapshotResponse.ok) {
              console.error("TikTok video metric snapshot failed", snapshotResponse.status);
              return Response.json({ error: "Video စာရင်းရရှိသော်လည်း Analytics မှတ်တမ်း သိမ်း၍ မရပါ။ ထပ်မံစမ်းကြည့်ပါ။" }, { status: 502 });
            }
          }

          if (signal.aborted) return new Response(null, { status: 499 });
          await saveSession(session.id, token, env, signal);
          return Response.json({
            videos: videos.map((video) => ({
              id: video.id,
              title: video.title || video.video_description || "TikTok Video",
              description: video.video_description || "",
              coverImageUrl: video.cover_image_url || null,
              shareUrl: video.share_url || `https://www.tiktok.com/video/${video.id}`,
              duration: video.duration ?? null,
              createdAt: video.create_time ? new Date(video.create_time * 1000).toISOString() : null,
              views: video.view_count ?? 0,
              likes: video.like_count ?? 0,
              comments: video.comment_count ?? 0,
              shares: video.share_count ?? 0,
            })),
            historySaved: true,
            recordedAt,
            hasMore: Boolean(payload.data?.has_more),
          }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          console.error("TikTok video analytics error", error);
          return Response.json({
            error: error instanceof Error ? error.message : "TikTok Video Analytics ရယူ၍ မရပါ။",
          }, { status: 500 });
        }
      },
    },
  },
});
