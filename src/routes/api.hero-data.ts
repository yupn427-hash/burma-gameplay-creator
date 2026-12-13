import { createFileRoute } from "@tanstack/react-router";
import { getCodeBasedHeroEntry } from "@/lib/hero-data-provider";
import { resolveSupportedHeroGame } from "@/lib/hero-game-support";

export const Route = createFileRoute("/api/hero-data")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const game = url.searchParams.get("game")?.trim() ?? "";
        const hero = url.searchParams.get("hero")?.trim() ?? "";
        const language = url.searchParams.get("language") === "en" ? "en" : "my";
        if (!game || !hero) {
          return Response.json(
            { error: language === "my" ? "Game နဲ့ Hero အမည် ထည့်ပါ။" : "Game and hero name are required." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
        if (game.length > 120 || hero.length > 120) {
          return Response.json(
            { error: language === "my" ? "ရှာဖွေမှုစာသား အလွန်ရှည်နေပါတယ်။" : "Search text is too long." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
        if (!resolveSupportedHeroGame(game)) {
          return Response.json(
            { error: language === "my" ? "Dota 2၊ MLBB Global နဲ့ Honor of Kings Global ကိုသာ ထောက်ပံ့ပါတယ်။" : "Only Dota 2, MLBB Global and Honor of Kings Global are supported." },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
        try {
          const entry = await getCodeBasedHeroEntry(game, hero, language, request.signal);
          return Response.json(entry, {
            headers: {
              "Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
              "X-Hero-Data-Mode": "code-based",
            },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Hero data could not be loaded.";
          const status = request.signal.aborted ? 499 : /မတွေ့ပါ|not found|registry|အမည်အပြည့်အစုံ/.test(message) ? 404 : 502;
          return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
