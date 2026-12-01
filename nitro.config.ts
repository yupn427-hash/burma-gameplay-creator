import { defineConfig } from "nitro";

export default defineConfig({
  cloudflare: {
    wrangler: {
      name: "burma-gameplay-creator",
      compatibility_flags: ["enable_request_signal"],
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
      // Private object storage for verified hero, skill, and item artwork.
      r2_buckets: [
        {
          binding: "HERO_IMAGE_STORAGE",
          bucket_name: "burma-gameplay-creator-images",
        },
        // Private storage for uploaded source videos and rendered subtitle exports.
        {
          binding: "VIDEO_STORAGE",
          bucket_name: "burma-gameplay-videos",
        },
      ],
      previews: {},
      triggers: { crons: ["17 3 * * *", "* * * * *"] },
      // Persist Worker invocation logs so production errors can be diagnosed in Observability.
      observability: {
        enabled: true,
        head_sampling_rate: 1,
        logs: {
          invocation_logs: true,
        },
      },
    },
  },
});
