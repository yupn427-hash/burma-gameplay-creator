import { createFileRoute } from "@tanstack/react-router";

type HeroImageBucket = {
  get(key: string): Promise<{
    body: ReadableStream<Uint8Array>;
    httpMetadata?: { contentType?: string; cacheControl?: string };
  } | null>;
};
type RuntimeRequest = Request & {
  runtime?: { cloudflare?: { env?: { HERO_IMAGE_STORAGE?: HeroImageBucket } } };
};

export const Route = createFileRoute("/api/hero-image/$key")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const key = params.key;
        if (!/^[a-f0-9]{64}$/.test(key)) {
          return new Response("Not found", { status: 404 });
        }
        const bucket = (request as RuntimeRequest).runtime?.cloudflare?.env?.HERO_IMAGE_STORAGE;
        if (!bucket) {
          return Response.json({ error: "Image storage is not configured" }, { status: 503 });
        }
        const object = await bucket.get(key);
        if (!object) return new Response("Not found", { status: 404 });
        const contentType = object.httpMetadata?.contentType;
        if (!contentType || !["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].includes(contentType)) {
          return new Response("Unsupported image", { status: 415 });
        }
        return new Response(object.body, {
          headers: {
            "Content-Type": contentType,
            "Cache-Control": object.httpMetadata?.cacheControl ?? "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
