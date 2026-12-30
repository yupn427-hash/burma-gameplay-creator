import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const automationSchema = z.object({
  enabled: z.boolean(),
  game: z.string().trim().min(1).max(100),
  topic: z.string().trim().max(240),
  audience: z.string().trim().min(1).max(160),
  platform: z.enum(["both", "tiktok", "facebook"]),
  duration: z.enum(["15", "30", "60", "90"]),
  tone: z.enum(["funny", "competitive", "professional", "friendly"]),
  language: z.enum(["my", "en"]),
});

type AutomationSettings = z.infer<typeof automationSchema>;
type CreatorAgentTaskSummary = {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  error: string | null;
  created_at: string;
  completed_at: string | null;
};

function getSupabaseRequestContext() {
  const request = getRequest();
  const authorization = request.headers.get("authorization");
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!authorization?.startsWith("Bearer ") || !url || !key) {
    throw new Error("Creator Agent Automation အတွက် Account Session မရှိပါ။ ပြန်လည်ဝင်ရောက်ပါ။");
  }
  return { authorization, url: url.replace(/\/$/, ""), key };
}

async function userDatabaseRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const context = getSupabaseRequestContext();
  const response = await fetch(`${context.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: context.key,
      Authorization: context.authorization,
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`Creator Agent data request failed (HTTP ${response.status}): ${detail}`);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

export const loadCreatorAgentAutomation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const query = new URLSearchParams({
      select: "enabled,game,topic,audience,platform,duration,tone,language,next_run_at",
      limit: "1",
    });
    const rows = await userDatabaseRequest<Array<AutomationSettings & { next_run_at: string }>>(
      `creator_agent_settings?${query}`,
    );
    return rows[0] ?? null;
  });

export const saveCreatorAgentAutomation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => automationSchema.parse(value))
  .handler(async ({ data, context }) => {
    const row = { ...data, user_id: context.userId, next_run_at: data.enabled ? new Date().toISOString() : undefined };
    await userDatabaseRequest("creator_agent_settings?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(row),
    });
    return { saved: true, enabled: data.enabled };
  });

export const loadCreatorAgentTaskHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const query = new URLSearchParams({
      select: "id,status,error,created_at,completed_at",
      order: "created_at.desc",
      limit: "10",
    });
    return await userDatabaseRequest<CreatorAgentTaskSummary[]>(`creator_agent_tasks?${query}`);
  });
