type ManualAuditEnv = {
  AI_CRON_TEST_TOKEN?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  GEMINI_API_KEY?: string;
  TAVILY_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
};

/** Report only whether required bindings exist; never return secret values. */
export function getAiMaintenanceDiagnostics(rawEnv: unknown) {
  const env = (rawEnv ?? {}) as ManualAuditEnv;
  return {
    worker: "burma-gameplay-creator",
    diagnosticsOnly: true,
    bindings: {
      manualAuditTokenConfigured: Boolean(env.AI_CRON_TEST_TOKEN),
      supabaseUrlConfigured: Boolean(env.SUPABASE_URL),
      supabaseServiceRoleKeyConfigured: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
      geminiApiKeyConfigured: Boolean(env.GEMINI_API_KEY),
      tavilyApiKeyConfigured: Boolean(env.TAVILY_API_KEY),
      braveSearchApiKeyConfigured: Boolean(env.BRAVE_SEARCH_API_KEY),
    },
  };
}
