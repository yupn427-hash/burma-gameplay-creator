import { createFileRoute } from "@tanstack/react-router";
import { cookie, randomToken, tiktokEnv } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/oauth")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { TIKTOK_CLIENT_KEY, TIKTOK_REDIRECT_URI, TIKTOK_SESSIONS } = tiktokEnv(request);
        if (!TIKTOK_CLIENT_KEY || !TIKTOK_REDIRECT_URI || !TIKTOK_SESSIONS) {
          return new Response("TikTok credentials သို့မဟုတ် KV binding မပြည့်စုံပါ။", { status: 503 });
        }
        const state = randomToken();
        await TIKTOK_SESSIONS.put(`oauth:${state}`, "1", { expirationTtl: 600 });
        const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
        url.search = new URLSearchParams({
          client_key: TIKTOK_CLIENT_KEY,
          response_type: "code",
          scope: "user.info.basic,video.upload",
          redirect_uri: TIKTOK_REDIRECT_URI,
          state,
        }).toString();
        return new Response(null, {
          status: 302,
          headers: {
            Location: url.toString(),
            "Set-Cookie": cookie("tiktok_oauth_state", state, 600),
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
