import { createFileRoute } from "@tanstack/react-router";

const ORIGIN = "https://burma-gameplay-creator.yupn427.workers.dev";
// Public, indexable pages only — no auth, settings, or API routes.
const PATHS = [
  "/",
  "/encyclopedia",
  "/voiceover",
  "/captions",
  "/video-enhancer",
  "/growth",
  "/ideas",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
];

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const urls = PATHS.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join("\n");
        const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
        return new Response(body, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
