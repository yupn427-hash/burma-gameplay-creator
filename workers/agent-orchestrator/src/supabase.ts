// Supabase state access via PostgREST, using the service-role key.
//
// The agent_* tables have RLS enabled with no policies, so only this
// service-role connection can reach them. The app's public clients cannot.

import type { Env } from "./types.ts";
import {
  normalizeSupabaseUrl,
  supabaseAuthHeaders,
  supabaseJwtClaims,
  supabaseKeyKind,
} from "./policy.ts";

export const SUPABASE_FETCH_TIMEOUT_MS = 20_000;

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
  let response: Response;
  try {
    // Timeout (audit P0-3): a hung Supabase call must not strand a tick.
    response = await fetch(`${base}/rest/v1${path}`, {
      ...init, headers, signal: AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error(`Supabase timeout after ${SUPABASE_FETCH_TIMEOUT_MS}ms for ${path}`, { cause: e });
    }
    throw e;
  }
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
  plan: {
    markdown?: string;
    issue_hash?: string;
    approval_epoch?: string | null;
    intake?: { failures: number; next_retry_at: string | null; issue_updated_at: string };
    split?: { done_chunks: number; done_files: Array<{ path: string; content: string }>; summaries: string[]; base_file_shas?: Record<string, string | null> } | null;
    reviewed?: {
      summary: string;
      files: Array<{ path: string; content: string }>;
      base_main_sha?: string;
      base_file_shas?: Record<string, string | null>;
    } | null;
  } | null;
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

export class QuotaExhaustedError extends Error {
  constructor(cap: number) { super(`daily Gemini cap ${cap} reached`); }
}

/**
 * Atomically reserve ONE Gemini request against the daily cap
 * (audit P1-7). Called before every HTTP attempt, including fallback
 * models, 500/503 retries and JSON retries, and re-checks the cap
 * every time. Increment is a CAS loop on the counter value, so
 * overlapping ticks cannot both slip under the cap.
 */
export async function reserveGeminiRequest(env: Env, dailyCap: number): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const current = await geminiRequestsToday(env);
    if (Number.isFinite(dailyCap) && current >= dailyCap) throw new QuotaExhaustedError(dailyCap);
    if (current === 0) {
      // Create today's row if absent; ignore-duplicates no-ops if a
      // concurrent tick created it first, then the CAS below decides.
      await supabaseFetch(env, `/agent_quota_daily?on_conflict=day`, {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({ day: todayUtc(), gemini_requests: 0, updated_at: new Date().toISOString() }),
      });
    }
    const rows = await supabaseFetch<Array<{ gemini_requests: number }>>(
      env,
      `/agent_quota_daily?day=eq.${todayUtc()}&gemini_requests=eq.${current}`,
      { method: "PATCH", body: JSON.stringify({ gemini_requests: current + 1, updated_at: new Date().toISOString() }) },
    );
    if (rows.length) return; // CAS won: this attempt is counted
    // CAS lost: another tick incremented first; re-read and re-check cap.
  }
  throw new Error("Gemini quota reservation kept losing CAS races; try next tick");
}

/** All stored lessons (unlimited storage; relevance selection in
 * policy.ts decides which few enter a prompt). Newest first. */
export async function allLessons(env:Env,limit=500):Promise<Array<{lesson:string;source?:string}>>{
 // Pinned human-taught lessons are fetched separately so they never
 // fall out of the recent-lessons window as events accumulate (P2).
 const fetchLessons=async(filter:string,lim:number)=>{
  try{const rows=await supabaseFetch<Array<{detail:{lesson?:string;source?:string}}>>(env,`/agent_events?event_type=eq.lesson${filter}&select=detail&order=created_at.desc&limit=${lim}`);
  return rows.map(r=>({lesson:r.detail?.lesson??"",source:r.detail?.source})).filter(r=>r.lesson);}catch{return[];}
 };
 const [pinned,recent]=await Promise.all([
  fetchLessons("&detail->>source=eq.human_learn",100),
  fetchLessons("",limit),
 ]);
 const seen=new Set<string>();const out:Array<{lesson:string;source?:string}>=[];
 for(const r of [...pinned,...recent]){if(seen.has(r.lesson))continue;seen.add(r.lesson);out.push(r);}
 return out;
}
/** Heartbeat retention (audit P2): delete heartbeat events older than
 * the retention window so agent_events does not grow unbounded. */
export async function deleteOldHeartbeats(env:Env,retentionDays=30):Promise<void>{
 const cutoff=new Date(Date.now()-retentionDays*24*60*60*1000).toISOString();
 await supabaseFetch(env,`/agent_events?event_type=eq.heartbeat&created_at=lt.${encodeURIComponent(cutoff)}`,{method:"DELETE"});
}
/** Events retention (item 7): noisy diagnostic events (raw outputs,
 * lesson selections, failure traces) expire after 90 days so
 * agent_events cannot grow unbounded. Lessons, QA/PR/approval records
 * are NEVER deleted — they are the team's memory and audit trail. */
export const RETENTION_EVENT_TYPES = ["lessons_selected","implementing_failed","intake_failed","planning_failed","review_completed","reviewed_files_persisted","implementing_started","planning_started"];
export async function deleteOldEvents(env:Env,retentionDays=90):Promise<void>{
 const cutoff=new Date(Date.now()-retentionDays*24*60*60*1000).toISOString();
 await supabaseFetch(env,`/agent_events?event_type=in.(${RETENTION_EVENT_TYPES.join(",")})&created_at=lt.${encodeURIComponent(cutoff)}`,{method:"DELETE"});
}
export async function taskStateCounts(env:Env):Promise<Record<string,number>>{
 const rows=await supabaseFetch<Array<{state:string}>>(env,`/agent_tasks?select=state&limit=500`);
 const out:Record<string,number>={};for(const r of rows)out[r.state]=(out[r.state]??0)+1;return out;
}

/**
 * Atomic task lock (audit P0-2). Overlapping ticks (cron + manual /run,
 * or a slow tick spanning the next cron) must never double-implement.
 * Claim is a single conditional UPDATE: it only lands when the current
 * lock is absent/expired AND the state is one the caller may claim
 * from. The lock expiry value (with random ms) is the owner token.
 * Returns null when another tick holds the lock.
 */
export interface TaskClaim { id: string; lockToken: string }
export async function claimTask(
  env: Env,
  task: {
    repo: string; issue_number: number; issue_title: string; state: string;
    target_files: string[]; attempts: number; branch?: string | null;
    allowedStates: string[];
  },
): Promise<TaskClaim | null> {
  const now = Date.now();
  const lockToken = new Date(now + 10 * 60 * 1000 + Math.floor(Math.random() * 1000)).toISOString();
  const fields = {
    issue_title: task.issue_title, state: task.state,
    target_files: task.target_files, attempts: task.attempts,
    ...(task.branch !== undefined ? { branch: task.branch } : {}),
    lock_expires_at: lockToken, updated_at: new Date(now).toISOString(),
  };
  // New issue: insert wins the lock; ignore-duplicates returns no row
  // when the task already exists, falling through to the CAS update.
  const inserted = await supabaseFetch<Array<{ id: string }>>(
    env, `/agent_tasks?on_conflict=repo,issue_number`, {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ repo: task.repo, issue_number: task.issue_number, ...fields }),
    });
  if (inserted[0]?.id) return { id: inserted[0].id, lockToken };
  const nowIso = encodeURIComponent(new Date(now).toISOString());
  const rows = await supabaseFetch<Array<{ id: string }>>(
    env,
    `/agent_tasks?repo=eq.${encodeURIComponent(task.repo)}&issue_number=eq.${task.issue_number}` +
      `&state=in.(${task.allowedStates.join(",")})` +
      `&or=(lock_expires_at.is.null,lock_expires_at.lt.${nowIso})`,
    { method: "PATCH", body: JSON.stringify(fields) },
  );
  return rows[0]?.id ? { id: rows[0].id, lockToken } : null;
}

/** Release a lock only if we still own it (token match). */
export async function releaseLock(env: Env, taskId: string, lockToken: string): Promise<void> {
  await supabaseFetch(env,
    `/agent_tasks?id=eq.${encodeURIComponent(taskId)}&lock_expires_at=eq.${encodeURIComponent(lockToken)}`,
    { method: "PATCH", body: JSON.stringify({ lock_expires_at: null, updated_at: new Date().toISOString() }) });
}
