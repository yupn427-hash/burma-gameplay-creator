import { describe, expect, it } from "vitest";
import { assertStagingSupabaseUrl, sanitizeStagingWranglerConfig } from "../../scripts/staging-config.mjs";

describe("staging build isolation", () => {
  it("accepts only the dedicated staging Supabase URL", () => {
    expect(() => assertStagingSupabaseUrl("https://guvdlrxltzaudonzddxp.supabase.co")).not.toThrow();
    expect(() => assertStagingSupabaseUrl("https://aalstdbkwwvgqzbtshjd.supabase.co")).toThrow();
    expect(() => assertStagingSupabaseUrl("https://attacker.supabase.co")).toThrow();
    expect(() => assertStagingSupabaseUrl(undefined)).toThrow();
  });
  it("removes production resources, preview settings, and cron triggers", () => {
    const result = sanitizeStagingWranglerConfig({
      name: "production", main: "index.mjs", vars: { SECRET_FLAG: "no" }, ai: { binding: "AI" },
      kv_namespaces: [{ binding: "TIKTOK_SESSIONS", id: "7a62cbe5ecb84bb296978cf3c7772394" }],
      r2_buckets: [{ bucket_name: "burma-gameplay-creator-images" }],
      previews: {}, triggers: { crons: ["* * * * *"] }, no_bundle: true,
      compatibility_flags: ["enable_request_signal"], observability: { enabled: true },
    });
    expect(result.name).toBe("burma-gameplay-creator-staging");
    expect(result.vars).toEqual({ BGC_ENVIRONMENT: "staging" });
    expect(result.ai).toEqual({ binding: "AI" });
    for (const key of ["kv_namespaces", "r2_buckets", "previews", "triggers", "no_bundle"]) expect(result[key]).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain("7a62cbe5ecb84bb296978cf3c7772394");
    expect(JSON.stringify(result)).not.toContain("burma-gameplay-creator-images");
  });
  it("fails closed on unknown generated Wrangler keys", () => {
    expect(() => sanitizeStagingWranglerConfig({ future_binding_type: [] })).toThrow(/Unexpected Wrangler config keys/);
  });
});
