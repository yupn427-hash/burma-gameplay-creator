import { defineConfig } from "nitro";

export default defineConfig({
  cloudflare: {
    wrangler: {
      name: "burma-gameplay-creator",
      // Keep the existing production KV namespace attached on every Wrangler deploy.
      kv_namespaces: [
        {
          binding: "TIKTOK_SESSIONS",
          id: "7a62cbe5ecb84bb296978cf3c7772394",
        },
      ],
      // Expose Cloudflare Workers AI to the Worker as env.AI.
      ai: {
        binding: "AI",
      },
      previews: {},
      triggers: { crons: ["17 3 * * *"] },
    },
  },
});
