import { spawnSync } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";

const supabaseUrl = process.env.STAGING_SUPABASE_URL;
const publishableKey = process.env.STAGING_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) {
  throw new Error("Set STAGING_SUPABASE_URL to the dedicated staging Supabase project URL.");
}
if (!publishableKey || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
  throw new Error("Set STAGING_SUPABASE_PUBLISHABLE_KEY to the staging project's publishable key (not a secret/service-role key).");
}

await Promise.all([
  rm(".output", { recursive: true, force: true }),
  rm("node_modules/.nitro", { recursive: true, force: true }),
  rm("node_modules/.vite", { recursive: true, force: true }),
]);

const build = spawnSync("bun", ["x", "vite", "build", "--mode", "staging"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  },
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const configPath = ".output/server/wrangler.json";
const config = JSON.parse(await readFile(configPath, "utf8"));
if (!config || typeof config !== "object" || Array.isArray(config)) {
  throw new Error("Invalid generated Wrangler configuration.");
}

config.name = "burma-gameplay-creator-staging";
config.main = "./index.mjs";
config.compatibility_flags = [...new Set([
  ...(Array.isArray(config.compatibility_flags) ? config.compatibility_flags : []),
  "enable_request_signal",
])];

// Rebuild the staging environment configuration instead of inheriting production vars.
config.vars = { BGC_ENVIRONMENT: "staging" };
config.ai = { binding: "AI" };

// Remove every known non-AI Worker binding. Fail closed if an unexpected binding
// type appears in a future generated config, rather than silently inheriting it.
const bindingKeys = [
  "kv_namespaces", "r2_buckets", "durable_objects", "services", "queues",
  "send_email", "analytics_engine_datasets", "dispatch_namespaces",
  "mtls_certificates", "hyperdrive", "vectorize", "images", "browser",
  "version_metadata", "unsafe", "tail_consumers", "workflows", "pipelines",
  "ratelimits", "secrets_store_secrets", "secrets_store",
];
for (const key of bindingKeys) delete config[key];

const allowedTopLevel = new Set([
  "name", "main", "compatibility_date", "compatibility_flags", "vars", "ai",
  "assets", "rules", "limits", "placement", "observability", "logpush",
  "workers_dev", "preview_urls", "keep_vars", "upload_source_maps",
]);
const unknownKeys = Object.keys(config).filter((key) => !allowedTopLevel.has(key));
if (unknownKeys.length) {
  throw new Error(`Unexpected Wrangler config keys; review before staging build: ${unknownKeys.join(", ")}`);
}

await access(".output/server/index.mjs");
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

const verified = JSON.parse(await readFile(configPath, "utf8"));
if (verified.name !== "burma-gameplay-creator-staging" || verified.main !== "./index.mjs") {
  throw new Error("Staging Worker identity or entry point verification failed.");
}
if (!verified.ai || verified.ai.binding !== "AI") {
  throw new Error("Staging Worker must retain the Cloudflare Workers AI binding.");
}
if (JSON.stringify(verified.vars) !== JSON.stringify({ BGC_ENVIRONMENT: "staging" })) {
  throw new Error("Staging Worker variables must contain only the staging environment marker.");
}
for (const key of bindingKeys) {
  if (verified[key] !== undefined) throw new Error(`Staging config unexpectedly contains binding: ${key}`);
}
for (const forbidden of [
  "TIKTOK_SESSIONS", "burma-gameplay-creator-images", "burma-gameplay-videos",
  "7a62cbe5ecb84bb296978cf3c7772394",
]) {
  if (JSON.stringify(verified).includes(forbidden)) {
    throw new Error(`Staging config unexpectedly references production resource: ${forbidden}`);
  }
}

console.log("Staging Worker config verified: dedicated name, staging-only vars, Workers AI binding, and no inherited production bindings.");
