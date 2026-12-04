import { spawnSync } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { assertStagingSupabaseUrl, sanitizeStagingWranglerConfig } from "./staging-config.mjs";

const supabaseUrl = process.env.STAGING_SUPABASE_URL;
const publishableKey = process.env.STAGING_SUPABASE_PUBLISHABLE_KEY;

assertStagingSupabaseUrl(supabaseUrl);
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
sanitizeStagingWranglerConfig(config);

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
