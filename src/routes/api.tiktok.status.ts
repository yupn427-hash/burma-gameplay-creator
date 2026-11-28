import { createFileRoute } from "@tanstack/react-router";
import { clearCookie, readSession, tiktokEnv } from "@/lib/tiktok.server";

export const Route = createFileRoute("/api/tiktok/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const session = await readSession(request);
        if (!session) return Response.json({ connected: false }, { headers: { "Cache-Control": "no-store" } });
        return Response.json({
          connected: true,
          displayName: session.token.display_name ?? null,
          avatarUrl: session.token.avatar_url ?? null,
          scopes: session.token.scope.split(",").filter(Boolean),
        }, { headers: { "Cache-Control": "no-store" } });
      },
      DELETE: async ({ request }) => {
        const session = await readSession(request);
        const env = tiktokEnv(request);
        const kv = env.TIKTOK_SESSIONS;
        if (session && kv) {
          try {
            await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY ?? "", client_secret: env.TIKTOK_CLIENT_SECRET ?? "", token: session.token.access_token }),
            });
          } catch { /* Local disconnect still clears the session. */ }
          await kv.delete(`session:${session.id}`);
        }
        return Response.json({ connected: false }, {
          headers: { "Set-Cookie": clearCookie("tiktok_session"), "Cache-Control": "no-store" },
        });
      },
    },
  },
});
