import { createFileRoute } from "@tanstack/react-router";
import { clearCookie, getTikTokCredentials, readSession, tiktokEnv } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const env = tiktokEnv(request);
        const production = getTikTokCredentials(env, "production");
        const sandbox = getTikTokCredentials(env, "sandbox");
        const configuration = {
          productionConfigured: Boolean(production.clientKey && production.clientSecret && production.redirectUri && env.TIKTOK_SESSIONS),
          sandboxConfigured: Boolean(sandbox.clientKey && sandbox.clientSecret && sandbox.redirectUri && env.TIKTOK_SESSIONS),
          videoListEnabled: (env as typeof env & { TIKTOK_VIDEO_LIST_ENABLED?: string }).TIKTOK_VIDEO_LIST_ENABLED === "true",
        };
        const session = await readSession(request);
        if (!session) return Response.json({ connected: false, configuration }, { headers: { "Cache-Control": "no-store" } });
        return Response.json({
          connected: true,
          displayName: session.token.display_name ?? null,
          avatarUrl: session.token.avatar_url ?? null,
          scopes: session.token.scope.split(",").filter(Boolean),
          mode: session.token.mode ?? "production",
          configuration,
        }, { headers: { "Cache-Control": "no-store" } });
      },
      DELETE: async ({ request }) => {
        const signal = request.signal;
        const session = await readSession(request);
        const env = tiktokEnv(request);
        const kv = env.TIKTOK_SESSIONS;
        if (session && kv) {
          const { clientKey, clientSecret } = getTikTokCredentials(env, session.token.mode ?? "production");
          if (clientKey && clientSecret) {
            try {
              await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({ client_key: clientKey, client_secret: clientSecret, token: session.token.access_token }),
                signal,
              });
            } catch { /* Local disconnect still clears the session. */ }
          }
          if (signal.aborted) return new Response(null, { status: 499 });
          await kv.delete(`session:${session.id}`);
        }
        if (signal.aborted) return new Response(null, { status: 499 });
        return Response.json({ connected: false }, {
          headers: { "Set-Cookie": clearCookie("tiktok_session"), "Cache-Control": "no-store" },
        });
      },
    },
  },
});
