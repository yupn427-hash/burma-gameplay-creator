type MaintenanceEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

export type AiMaintenanceRunUpdate = {
  status: "completed" | "partial" | "failed";
  finished_at: string;
  duration_ms: number;
  critic_status: string;
  critic_audited: number;
  critic_batches: number;
  optimizer_status: string;
  optimizer_tasks: string[];
  optimizer_task_count: number;
};

function headers(key: string, extra: Record<string, string> = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extra };
}

async function writeRun(env: MaintenanceEnv, path: string, init: RequestInit): Promise<Response> {
  const base = env.SUPABASE_URL!.endsWith("/") ? env.SUPABASE_URL!.slice(0, -1) : env.SUPABASE_URL!;
  return fetch(`${base}/rest/v1/ai_maintenance_runs${path}`, {
    ...init,
    headers: headers(env.SUPABASE_SERVICE_ROLE_KEY!, init.headers as Record<string, string> | undefined),
    signal: AbortSignal.timeout(10_000),
  });
}

export async function startAiMaintenanceRun(env: MaintenanceEnv, scheduledTime?: number): Promise<number | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const response = await writeRun(env, "", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        status: "running",
        scheduled_at: typeof scheduledTime === "number" ? new Date(scheduledTime).toISOString() : null,
        started_at: new Date().toISOString(),
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json() as Array<{ id: number }>;
    return rows[0]?.id ?? null;
  } catch (error) {
    console.warn("AI maintenance run start could not be persisted", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return null;
  }
}

export async function finishAiMaintenanceRun(
  env: MaintenanceEnv,
  runId: number | null,
  update: AiMaintenanceRunUpdate,
): Promise<void> {
  if (!runId || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const response = await writeRun(env, `?id=eq.${runId}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(update),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    console.warn("AI maintenance run completion could not be persisted", {
      runId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
}
