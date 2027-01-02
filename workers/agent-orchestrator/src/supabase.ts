// Supabase state access via PostgREST, using the service-role key.
//
// The agent_* tables have RLS enabled with no policies, so only this
// service-role connection can reach them. The app's public clients cannot.

import type { Env } from "./types";
import {
  normalizeSupabaseUrl,
  supabaseAuthHeaders,
  supabaseJwtClaims,
  supabaseKeyKind,
} from "./policy";

async function supabaseFetch<T>(
  env: Env,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    ...supabaseAuthHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
  }
  const base = normalizeSupabaseUrl(env.SUPABASE_URL);
  const response = await fetch(`${base}/rest/v1${path}`, { ...init, headers });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Supabase ${response.status} for ${path} ` +
        `(key_kind=${supabaseKeyKind(env.SUPABASE_SERVICE_ROLE_KEY)} ` +
        `jwt_ref=${supabaseJwtClaims(env.SUPABASE_SERVICE_ROLE_KEY).ref ?? "?"} ` +
        `jwt_role=${supabaseJwtClaims(env.SUPABASE_SERVICE_ROLE_KEY).role ?? "?"}): ${text.slice(0, 300)}`,
    );
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Read one agent_config value. Returns null when the key is absent. */
export async function getConfigValue(env: Env, key: string): Promise<unknown> {
  const rows = await supabaseFetch<Array<{ value: unknown }>>(
    env,
    `/agent_config?key=eq.${encodeURIComponent(key)}&select=value`,
  );
  return rows[0]?.value ?? null;
}

export interface AgentTask {
  id: string;
  state: string;
  attempts: number;
  lock_expires_at: string | null;
  updated_at: string | null;
  plan: { markdown?: string; reviewed?: { summary: string; files: Array<{ path: string; content: string }> } | null } | null;
  branch: string | null;
  pr_number: number | null;
  last_error: string | null;
}

export async function findTask(
  env: Env,
  repo: string,
  issueNumber: number,
): Promise<AgentTask | null> {
  const rows = await supabaseFetch<AgentTask[]>(
    env,
    `/agent_tasks?repo=eq.${encodeURIComponent(repo)}&issue_number=eq.${issueNumber}` +
      `&select=id,state,attempts,lock_expires_at,updated_at,plan,branch,pr_number,last_error`,
  );
  return rows[0] ?? null;
}

/** Insert or update the task row for an issue, returning its id. */
export async function upsertTask(
  env: Env,
  task: {
    repo: string;
    issue_number: number;
    issue_title: string;
    state: string;
    target_files: string[];
    plan?: unknown;
    attempts?: number;
    lock_expires_at?: string | null;
    last_error?: string | null;
    branch?: string | null;
    pr_number?: number | null;
  },
): Promise<string> {
  // PostgREST upserts default to the primary key (id) as the conflict
  // target; the id is generated, so updates must name the unique
  // (repo, issue_number) constraint explicitly or they collide with it.
  const rows = await supabaseFetch<Array<{ id: string }>>(
    env,
    `/agent_tasks?on_conflict=repo,issue_number`,
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({ ...task, updated_at: new Date().toISOString() }),
    },
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("Supabase did not return the upserted task id");
  return id;
}

export async function insertRun(
  env: Env,
  run: {
    task_id: string;
    role: string;
    status: string;
    model?: string;
    gemini_requests?: number;
    input_tokens?: number | null;
    output_tokens?: number | null;
    error?: string;
  },
): Promise<void> {
  await supabaseFetch(env, `/agent_runs`, {
    method: "POST",
    body: JSON.stringify({ ...run, finished_at: new Date().toISOString() }),
  });
}

export async function insertEvent(
  env: Env,
  taskId: string | null,
  eventType: string,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await supabaseFetch(env, `/agent_events`, {
    method: "POST",
    body: JSON.stringify({ task_id: taskId, event_type: eventType, detail }),
  });
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Gemini requests already used today (UTC). */
export async function geminiRequestsToday(env: Env): Promise<number> {
  const rows = await supabaseFetch<Array<{ gemini_requests: number }>>(
    env,
    `/agent_quota_daily?day=eq.${todayUtc()}&select=gemini_requests`,
  );
  return rows[0]?.gemini_requests ?? 0;
}

/**
 * Add to today's Gemini counter. Concurrency is 1 (one issue per cron run),
 * so a read-then-upsert is sufficient for phase 1.
 */
export async function addGeminiRequests(env: Env, count: number): Promise<void> {
  const current = await geminiRequestsToday(env);
  await supabaseFetch(env, `/agent_quota_daily?on_conflict=day`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      day: todayUtc(),
      gemini_requests: current + count,
      updated_at: new Date().toISOString(),
    }),
  });
}

/** All stored lessons (unlimited storage; relevance selection in
 * policy.ts decides which few enter a prompt). Newest first. */
export async function allLessons(env:Env,limit=500):Promise<Array<{lesson:string;source?:string}>>{
 try{const rows=await supabaseFetch<Array<{detail:{lesson?:string;source?:string}}>>(env,`/agent_events?event_type=eq.lesson&select=detail&order=created_at.desc&limit=${limit}`);
 return rows.map(r=>({lesson:r.detail?.lesson??"",source:r.detail?.source})).filter(r=>r.lesson);}catch{return[];}
}
export async function taskStateCounts(env:Env):Promise<Record<string,number>>{
 const rows=await supabaseFetch<Array<{state:string}>>(env,`/agent_tasks?select=state&limit=500`);
 const out:Record<string,number>={};for(const r of rows)out[r.state]=(out[r.state]??0)+1;return out;
}
