const STAGING_SUPABASE_URL = "https://guvdlrxltzaudonzddxp.supabase.co";

export function assertStagingSupabaseUrl(value) {
  if (value !== STAGING_SUPABASE_URL) {
    throw new Error("STAGING_SUPABASE_URL must point to the dedicated staging Supabase project.");
  }
}

export function sanitizeStagingWranglerConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Invalid generated Wrangler configuration.");
  }
  config.name = "burma-gameplay-creator-staging";
  config.main = "./index.mjs";
  config.compatibility_flags = [...new Set([
    ...(Array.isArray(config.compatibility_flags) ? config.compatibility_flags : []),
    "enable_request_signal",
  ])];
  config.vars = { BGC_ENVIRONMENT: "staging" };
  config.ai = { binding: "AI" };

  const bindingKeys = [
    "kv_namespaces", "r2_buckets", "durable_objects", "services", "queues",
    "send_email", "analytics_engine_datasets", "dispatch_namespaces",
    "mtls_certificates", "hyperdrive", "vectorize", "images", "browser",
    "version_metadata", "unsafe", "tail_consumers", "workflows", "pipelines",
    "ratelimits", "secrets_store_secrets", "secrets_store",
  ];
  for (const key of bindingKeys) delete config[key];
  delete config.previews;
  delete config.triggers;
  // Nitro build metadata, not a supported Wrangler deployment setting.
  delete config.no_bundle;

  const allowedTopLevel = new Set([
    "name", "main", "compatibility_date", "compatibility_flags", "vars", "ai",
    "assets", "rules", "limits", "placement", "observability", "logpush",
    "workers_dev", "preview_urls", "keep_vars", "upload_source_maps",
  ]);
  const unknownKeys = Object.keys(config).filter((key) => !allowedTopLevel.has(key));
  if (unknownKeys.length) {
    throw new Error(`Unexpected Wrangler config keys; review before staging build: ${unknownKeys.join(", ")}`);
  }
  for (const forbidden of [
    "TIKTOK_SESSIONS", "burma-gameplay-creator-images", "burma-gameplay-videos",
    "7a62cbe5ecb84bb296978cf3c7772394",
  ]) {
    if (JSON.stringify(config).includes(forbidden)) {
      throw new Error(`Staging config unexpectedly references production resource: ${forbidden}`);
    }
  }
  return config;
}
