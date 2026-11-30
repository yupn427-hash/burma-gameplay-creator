import { createFileRoute } from "@tanstack/react-router";
import { cookie, getTikTokCredentials, randomToken, tiktokEnv, type TikTokMode } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/oauth")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const env = tiktokEnv(request);
        const requestedMode = new URL(request.url).searchParams.get("mode");
        const mode: TikTokMode = requestedMode === "sandbox" ? "sandbox" : "production";
        const { clientKey, redirectUri } = getTikTokCredentials(env, mode);
        const { TIKTOK_SESSIONS } = env;
        if (!clientKey || !redirectUri || !TIKTOK_SESSIONS) {
          return new Response(
            mode === "sandbox"
              ? "Sandbox credentials သို့မဟုတ် KV binding မပြည့်စုံပါ။ Cloudflare Variables ကိုစစ်ပါ။"
              : "TikTok credentials သို့မဟုတ် KV binding မပြည့်စုံပါ။",
            { status: 503 },
          );
        }
        const state = randomToken();
        await TIKTOK_SESSIONS.put(`oauth:${state}`, mode, { expirationTtl: 600 });
        const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
        url.search = new URLSearchParams({
          client_key: clientKey,
          response_type: "code",
          scope: ["user.info.basic", "user.info.profile", "user.info.stats", "video.upload", ...((env as typeof env & { TIKTOK_VIDEO_LIST_ENABLED?: string }).TIKTOK_VIDEO_LIST_ENABLED === "true" ? ["video.list"] : [])].join(","),
          redirect_uri: redirectUri,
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
