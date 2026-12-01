import { spawnSync } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";

// Cloudflare Workers Builds may restore a previous build-output cache. Remove
// generated Nitro/Vite output first so the SSR bundle is always built from the
// checked-out source tree (not a stale bundle containing old Worker-only imports).
await Promise.all([
  rm(".output", { recursive: true, force: true }),
  rm("node_modules/.nitro", { recursive: true, force: true }),
  rm("node_modules/.vite", { recursive: true, force: true }),
]);

console.log("Cleared cached Cloudflare/Vite build artifacts; building from current source.");

const build = spawnSync("bun", ["x", "vite", "build"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const configPath = ".output/server/wrangler.json";
const config = JSON.parse(await readFile(configPath, "utf8"));

if (!config || typeof config !== "object" || Array.isArray(config)) {
  throw new Error(`Invalid Wrangler configuration at ${configPath}`);
}

// The Lovable/Workers Builds pipeline deploys this generated config directly.
// Apply the canonical Worker name and the existing KV namespace here so they
// are present in the exact file passed to "wrangler deploy".
config.name = "burma-gameplay-creator";
const compatibilityFlags = Array.isArray(config.compatibility_flags) ? config.compatibility_flags : [];
config.compatibility_flags = [...new Set([...compatibilityFlags, "enable_request_signal"])];
// Nitro emits the Cloudflare Worker entry bundle at .output/server/index.mjs.
// The generated Wrangler config may omit `main`, which makes `wrangler deploy`
// fail with "Missing entry-point" when deploying from this directory.
config.main = "./index.mjs";
await access(".output/server/index.mjs");
const kvNamespaces = Array.isArray(config.kv_namespaces) ? config.kv_namespaces : [];
config.kv_namespaces = [
  ...kvNamespaces.filter((namespace) => namespace?.binding !== "TIKTOK_SESSIONS"),
  {
    binding: "TIKTOK_SESSIONS",
    id: "7a62cbe5ecb84bb296978cf3c7772394",
  },
];

// Keep both private R2 buckets in the final generated config consumed by Wrangler.
// This explicit merge prevents build adapters from silently dropping a binding
// declared in nitro.config.ts.
const r2Buckets = Array.isArray(config.r2_buckets) ? config.r2_buckets : [];
config.r2_buckets = [
  ...r2Buckets.filter((bucket) => !["HERO_IMAGE_STORAGE", "VIDEO_STORAGE"].includes(bucket?.binding)),
  {
    binding: "HERO_IMAGE_STORAGE",
    bucket_name: "burma-gameplay-creator-images",
  },
  {
    binding: "VIDEO_STORAGE",
    bucket_name: "burma-gameplay-videos",
  },
];

config.previews = config.previews ?? {};
config.triggers = config.triggers ?? {};
const cronTriggers = Array.isArray(config.triggers.crons) ? config.triggers.crons : [];
config.triggers.crons = [...new Set([...cronTriggers, "17 3 * * *", "* * * * *"])];
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

const verified = JSON.parse(await readFile(configPath, "utf8"));
if (verified.main !== "./index.mjs") {
  throw new Error("Failed to set the Cloudflare Worker entry point.");
}
if (!verified.compatibility_flags?.includes("enable_request_signal")) {
  throw new Error("Failed to enable Cloudflare request cancellation signals.");
}
if (verified.name !== "burma-gameplay-creator") {
  throw new Error("Failed to set the canonical Cloudflare Worker name.");
}
if (!verified.kv_namespaces?.some(
  (namespace) => namespace.binding === "TIKTOK_SESSIONS" &&
    namespace.id === "7a62cbe5ecb84bb296978cf3c7772394",
)) {
  throw new Error("Failed to attach the existing TIKTOK_SESSIONS KV namespace.");
}
for (const expected of [
  { binding: "HERO_IMAGE_STORAGE", bucket_name: "burma-gameplay-creator-images" },
  { binding: "VIDEO_STORAGE", bucket_name: "burma-gameplay-videos" },
]) {
  if (!verified.r2_buckets?.some(
    (bucket) => bucket.binding === expected.binding && bucket.bucket_name === expected.bucket_name,
  )) {
    throw new Error(`Failed to attach the private ${expected.binding} R2 bucket.`);
  }
}
if (!verified.previews || typeof verified.previews !== "object") {
  throw new Error("Failed to add the required Wrangler previews configuration.");
}
if (!verified.triggers?.crons?.includes("17 3 * * *")) {
  throw new Error("Failed to configure the daily automatic AI critic and prompt improvement Cron.");
}
if (!verified.triggers?.crons?.includes("* * * * *")) {
  throw new Error("Failed to configure the Subtitle Studio background processing Cron.");
}

console.log("Verified Wrangler Worker name, KV and both private R2 bindings, Preview configuration, daily AI Cron, and minute Subtitle Studio background Cron.");
