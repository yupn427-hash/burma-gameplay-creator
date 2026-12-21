import { describe, expect, it } from "vitest";
import { getAiMaintenanceDiagnostics } from "./lib/ai-maintenance-diagnostics";

describe("AI maintenance diagnostics", () => {
  it("reports binding presence without exposing secret values", () => {
    const result = getAiMaintenanceDiagnostics({
      AI_CRON_TEST_TOKEN: "private-test-token",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "private-service-role-key",
      GEMINI_API_KEY: "private-gemini-key",
      TAVILY_API_KEY: "private-tavily-key",
      BRAVE_SEARCH_API_KEY: "private-brave-key",
    });

    expect(result.bindings).toEqual({
      manualAuditTokenConfigured: true,
      supabaseUrlConfigured: true,
      supabaseServiceRoleKeyConfigured: true,
      geminiApiKeyConfigured: true,
      tavilyApiKeyConfigured: true,
      braveSearchApiKeyConfigured: true,
    });
    expect(JSON.stringify(result)).not.toContain("private-");
    expect(result.diagnosticsOnly).toBe(true);
  });

  it("reports missing bindings as false", () => {
    const result = getAiMaintenanceDiagnostics({});
    expect(Object.values(result.bindings).every((configured) => configured === false)).toBe(true);
  });

  it("safely handles an undefined Worker environment", () => {
    const result = getAiMaintenanceDiagnostics(undefined);
    expect(Object.values(result.bindings).every((configured) => configured === false)).toBe(true);
  });
});
