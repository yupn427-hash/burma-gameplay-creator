import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

type UsageEnv = {
  SUPABASE_URL?: string | undefined;
  SUPABASE_SERVICE_ROLE_KEY?: string | undefined;
  SUPABASE_PUBLISHABLE_KEY?: string | undefined;
  AI_USAGE_ADMIN_EMAILS?: string | undefined;
  AI_DAILY_REQUEST_LIMIT?: string | undefined;
  AI_MONTHLY_REQUEST_LIMIT?: string | undefined;
  AI_MODEL?: string | undefined;
  GEMINI_INPUT_USD_PER_MILLION?: string | undefined;
  GEMINI_OUTPUT_USD_PER_MILLION?: string | undefined;
  TAVILY_API_KEY?: string | undefined;
  BRAVE_SEARCH_API_KEY?: string | undefined;
  TIKTOK_SESSIONS?: { get(key: string): Promise<string | null> } | undefined;
};
function env(): UsageEnv {
  const request = getRequest() as (Request & { runtime?: { cloudflare?: { env?: UsageEnv } } }) | undefined;
  const bindings = request?.runtime?.cloudflare?.env ?? {};
  const local = typeof process !== "undefined" ? process.env : {};
  return {
    SUPABASE_URL: bindings.SUPABASE_URL ?? local.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: bindings.SUPABASE_SERVICE_ROLE_KEY ?? local.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_PUBLISHABLE_KEY: bindings.SUPABASE_PUBLISHABLE_KEY ?? local.SUPABASE_PUBLISHABLE_KEY,
    AI_USAGE_ADMIN_EMAILS: bindings.AI_USAGE_ADMIN_EMAILS ?? local.AI_USAGE_ADMIN_EMAILS,
    AI_DAILY_REQUEST_LIMIT: bindings.AI_DAILY_REQUEST_LIMIT ?? local.AI_DAILY_REQUEST_LIMIT,
    AI_MONTHLY_REQUEST_LIMIT: bindings.AI_MONTHLY_REQUEST_LIMIT ?? local.AI_MONTHLY_REQUEST_LIMIT,
    AI_MODEL: bindings.AI_MODEL ?? local.AI_MODEL,
    GEMINI_INPUT_USD_PER_MILLION: bindings.GEMINI_INPUT_USD_PER_MILLION ?? local.GEMINI_INPUT_USD_PER_MILLION,
    GEMINI_OUTPUT_USD_PER_MILLION: bindings.GEMINI_OUTPUT_USD_PER_MILLION ?? local.GEMINI_OUTPUT_USD_PER_MILLION,
    TAVILY_API_KEY: bindings.TAVILY_API_KEY ?? local.TAVILY_API_KEY,
    BRAVE_SEARCH_API_KEY: bindings.BRAVE_SEARCH_API_KEY ?? local.BRAVE_SEARCH_API_KEY,
    TIKTOK_SESSIONS: bindings.TIKTOK_SESSIONS,
  };
}
type Event = { user_id: string | null; user_email: string | null; model: string; task: string; status: string; prompt_tokens: number; output_tokens: number; total_tokens: number; thinking_tokens: number; duration_ms: number; created_at: string };
type UsageTotals = { requests: number; promptTokens: number; outputTokens: number; totalTokens: number; thinkingTokens: number };
type UsageSummary = {
  email: string;
  isAdmin: boolean;
  limits: { dailyRequests: number; monthlyRequests: number };
  user: { daily: UsageTotals; monthly: UsageTotals; dailyEstimatedCostUsd: number | null; monthlyEstimatedCostUsd: number | null };
  pricingConfigured: boolean;
  period: { monthStart: string; dayStart: string };
  global?: {
    daily: UsageTotals;
    monthly: UsageTotals;
    dailyEstimatedCostUsd: number | null;
    monthlyEstimatedCostUsd: number | null;
    unattributedRequests: number;
    byModel: Array<{ model: string; requests: number }>;
    recent: Array<{ email: string | null; model: string; task: string; totalTokens: number; createdAt: string }>;
    tavily: { configured: boolean; monthlyCreditsUsed: number | null; monthlyCreditLimit: number; remainingCredits: number | null };
    brave: { configured: boolean; monthlyRequestsUsed: number | null; monthlyRequestLimit: number; remainingRequests: number | null };
  };
};
const numberSetting = (value?: string) => value && /^\d+$/.test(value) ? Number(value) : null;
const rateSetting = (value?: string) => value && /^\d+(\.\d+)?$/.test(value) ? Number(value) : null;

export const getAiUsageSummary = createServerFn({ method: "POST" })
  .validator((data) => z.object({ accessToken: z.string().min(20).max(4096) }).parse(data))
  .handler(async ({ data }) => {
    const config = env();
    if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Usage service is not configured.");
    const base = config.SUPABASE_URL.replace(/\/$/, "");
    const authResponse = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: config.SUPABASE_PUBLISHABLE_KEY ?? config.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${data.accessToken}` },
    });
    if (!authResponse.ok) throw new Error("Session expired. Please sign in again.");
    const user = await authResponse.json() as { id?: string | undefined; email?: string | undefined };
    if (!user.id || !user.email) throw new Error("Unable to verify account.");
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const adminEmails = (config.AI_USAGE_ADMIN_EMAILS ?? "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
    const adminRegistryResponse = await fetch(`${base}/rest/v1/ai_usage_admins?select=email`, { headers: { apikey: config.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}` } });
    if (!adminRegistryResponse.ok) throw new Error("Unable to verify admin permissions.");
    const registeredAdmins = await adminRegistryResponse.json() as {email:string}[];
    const isAdmin = adminEmails.includes(user.email.toLowerCase()) || registeredAdmins.some(x => x.email.toLowerCase() === user.email!.toLowerCase());
    const query = new URLSearchParams({
      select: "user_id,user_email,model,task,status,prompt_tokens,output_tokens,total_tokens,thinking_tokens,duration_ms,created_at",
      created_at: `gte.${monthStart}`,
      order: "created_at.desc",
      limit: isAdmin ? "10000" : "5000",
    });
    if (!isAdmin) query.set("user_id", `eq.${user.id}`);
    const response = await fetch(`${base}/rest/v1/ai_usage_events?${query.toString()}`, {
      headers: { apikey: config.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}` },
    });
    if (!response.ok) throw new Error("Unable to load AI usage records.");
    const events = await response.json() as Event[];
    const mine = events.filter(e => e.user_id === user.id);
    const day = mine.filter(e => e.created_at >= dayStart);
    const sum = (rows: Event[]) => rows.reduce((a, e) => ({
      requests: a.requests + 1, promptTokens: a.promptTokens + e.prompt_tokens,
      outputTokens: a.outputTokens + e.output_tokens, totalTokens: a.totalTokens + e.total_tokens,
      thinkingTokens: a.thinkingTokens + e.thinking_tokens,
    }), { requests: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, thinkingTokens: 0 });
    // Official Gemini Developer API Standard pricing for gemini-3.5-flash-lite.
    // Explicit Cloudflare environment rates always take precedence.
    const activeModel = config.AI_MODEL || "gemini-3.5-flash-lite";
    const knownDefaultModel = activeModel === "gemini-3.5-flash-lite";
    const inputRate = rateSetting(config.GEMINI_INPUT_USD_PER_MILLION) ?? (knownDefaultModel ? 0.30 : null);
    const outputRate = rateSetting(config.GEMINI_OUTPUT_USD_PER_MILLION) ?? (knownDefaultModel ? 2.50 : null);
    const cost = (s: ReturnType<typeof sum>) => inputRate === null || outputRate === null ? null
      : s.promptTokens * inputRate / 1_000_000 + (s.outputTokens + s.thinkingTokens) * outputRate / 1_000_000;
    const userDaily = sum(day);
    const userMonthly = sum(mine);
    const result: UsageSummary = {
      email: user.email, isAdmin,
      limits: { dailyRequests: numberSetting(config.AI_DAILY_REQUEST_LIMIT) ?? 30, monthlyRequests: numberSetting(config.AI_MONTHLY_REQUEST_LIMIT) ?? 500 },
      user: { daily: userDaily, monthly: userMonthly, dailyEstimatedCostUsd: cost(userDaily), monthlyEstimatedCostUsd: cost(userMonthly) },
      pricingConfigured: inputRate !== null && outputRate !== null,
      period: { monthStart, dayStart },
    };
    if (isAdmin) {
      const todayAll = events.filter(e => e.created_at >= dayStart);
      const monthAll = events;
      const globalDaily = sum(todayAll);
      const globalMonthly = sum(monthAll);
      result.global = {
        daily: globalDaily, monthly: globalMonthly,
        dailyEstimatedCostUsd: cost(globalDaily), monthlyEstimatedCostUsd: cost(globalMonthly),
        unattributedRequests: monthAll.filter(e => !e.user_id).length,
        byModel: Object.entries(monthAll.reduce<Record<string, number>>((a,e) => { a[e.model]=(a[e.model]??0)+1; return a; }, {})).map(([model,requests])=>({model,requests})),
        recent: monthAll.slice(0,100).map(e => ({ email: e.user_email, model: e.model, task: e.task, totalTokens: e.total_tokens, createdAt: e.created_at })),
        brave: await (async () => {
          const now = new Date();
          const key = "brave:requests:" + now.getUTCFullYear() + "-" + String(now.getUTCMonth() + 1).padStart(2, "0");
          let monthlyRequestsUsed: number | null = null;
          if (config.TIKTOK_SESSIONS) {
            try {
              const raw = await config.TIKTOK_SESSIONS.get(key);
              monthlyRequestsUsed = Math.max(0, Number.parseInt(raw ?? "0", 10) || 0);
            } catch (error) {
              console.warn("Brave usage dashboard read failed", error instanceof Error ? error.name : "UnknownError");
            }
          }
          return {
            configured: Boolean(config.BRAVE_SEARCH_API_KEY),
            monthlyRequestsUsed,
            monthlyRequestLimit: 900,
            remainingRequests: monthlyRequestsUsed === null ? null : Math.max(0, 900 - monthlyRequestsUsed),
          };
        })(),
        tavily: await (async () => {
          const now = new Date();
          const key = "tavily:credits:" + now.getUTCFullYear() + "-" + String(now.getUTCMonth() + 1).padStart(2, "0");
          let monthlyCreditsUsed: number | null = null;
          if (config.TIKTOK_SESSIONS) {
            try {
              const raw = await config.TIKTOK_SESSIONS.get(key);
              monthlyCreditsUsed = Math.max(0, Number.parseInt(raw ?? "0", 10) || 0);
            } catch (error) {
              console.warn("Tavily usage dashboard read failed", error instanceof Error ? error.name : "UnknownError");
            }
          }
          return {
            configured: Boolean(config.TAVILY_API_KEY),
            monthlyCreditsUsed,
            monthlyCreditLimit: 900,
            remainingCredits: monthlyCreditsUsed === null ? null : Math.max(0, 900 - monthlyCreditsUsed),
          };
        })(),
      };
    }
    return result;
  });
