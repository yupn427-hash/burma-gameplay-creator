import { defineConfig } from "nitro";

// Cloudflare Workers Preview deployments require a previews block.
// Keep it empty for now; add preview-only bindings and variables here
// when dedicated staging resources are available.
export default defineConfig({
  cloudflare: {
    wrangler: {
      previews: {},
    },
  },
});
