import { createFileRoute } from "@tanstack/react-router";
import { clearCookie, cookie, cookieValue, getTikTokCredentials, randomToken, saveSession, tiktokEnv, type TikTokToken, type TikTokMode } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const state = url.searchParams.get("state");
        const code = url.searchParams.get("code");
        const error = url.searchParams.get("error_description") ?? url.searchParams.get("error");
        const env = tiktokEnv(request);
        const stateCookie = cookieValue(request, "tiktok_oauth_state");
        const fail = (message: string, status = 400) => new Response(message, {
          status,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Set-Cookie": clearCookie("tiktok_oauth_state"), "Cache-Control": "no-store" },
        });
        if (error) return fail(`TikTok ခွင့်ပြုချက် မအောင်မြင်ပါ: ${error}`);
        if (!state || !stateCookie || state !== stateCookie || !env.TIKTOK_SESSIONS) return fail("OAuth state မကိုက်ညီပါ။ ပြန်စမ်းပါ။");
        const stateKey = `oauth:${state}`;
        const storedMode = await env.TIKTOK_SESSIONS.get(stateKey);
        await env.TIKTOK_SESSIONS.delete(stateKey);
        if (storedMode !== "sandbox" && storedMode !== "production") return fail("OAuth state သက်တမ်းကုန်သွားပါပြီ။ ပြန်စမ်းပါ။");
        const mode: TikTokMode = storedMode;
        const { clientKey, clientSecret, redirectUri } = getTikTokCredentials(env, mode);
        if (!code || !clientKey || !clientSecret || !redirectUri) return fail("TikTok configuration မပြည့်စုံပါ။", 503);

        const form = new URLSearchParams({
          client_key: clientKey,
          client_secret: clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        });
        const tokenResponse = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
          body: form,
        });
        const result = await tokenResponse.json() as Record<string, unknown>;
        if (!tokenResponse.ok || typeof result.access_token !== "string" || typeof result.refresh_token !== "string") {
          console.error("TikTok token exchange failed", result.error, result.log_id);
          return fail("TikTok အကောင့်ချိတ်ဆက်မှု မအောင်မြင်ပါ။ Credentials နဲ့ Redirect URI ကို စစ်ဆေးပါ။", 502);
        }

        const token: TikTokToken = {
          access_token: result.access_token,
          refresh_token: result.refresh_token,
          open_id: String(result.open_id ?? ""),
          scope: String(result.scope ?? ""),
          expires_at: Date.now() + Number(result.expires_in ?? 7200) * 1000,
          refresh_expires_at: Date.now() + Number(result.refresh_expires_in ?? 0) * 1000,
          mode,
        };
        const profileResponse = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url", {
          headers: { Authorization: `Bearer ${token.access_token}` },
        });
        if (profileResponse.ok) {
          const profile = await profileResponse.json() as { data?: { user?: { display_name?: string; avatar_url?: string } } };
          if (profile.data?.user?.display_name) token.display_name = profile.data.user.display_name;
          if (profile.data?.user?.avatar_url) token.avatar_url = profile.data.user.avatar_url;
        }
        const sessionId = randomToken();
        await saveSession(sessionId, token, env);
        return new Response(null, {
          status: 302,
          headers: [
            ["Location", "/settings?tiktok=connected"],
            ["Set-Cookie", cookie("tiktok_session", sessionId, Math.max(60, Number(result.refresh_expires_in ?? 15552000)))],
            ["Set-Cookie", clearCookie("tiktok_oauth_state")],
            ["Cache-Control", "no-store"],
          ],
        });
      },
    },
  },
});
