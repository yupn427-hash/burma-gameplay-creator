import { askJson } from "./ai.server";
import { reviewCreatorPackages } from "./creator-agent-quality";
import type { ContentPackageInput, ContentPackageItem } from "./services";

type CreatorAgentRuntimeEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  AI_MODEL?: string;
  AI_MODEL_FAST?: string;
  AI_MODEL_REASONING?: string;
  AI_MODEL_CREATIVE?: string;
  AI_PROVIDER?: string;
  AI_PROVIDER_FAST?: string;
  AI_PROVIDER_REASONING?: string;
  AI_PROVIDER_CREATIVE?: string;
  AI_FALLBACK_PROVIDERS?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_MODEL?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL_REASONING?: string;
  GEMINI_MODEL_CREATIVE?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  OPENAI_MODEL_FAST?: string;
  OPENAI_MODEL_REASONING?: string;
  OPENAI_MODEL_CREATIVE?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
  OPENROUTER_MODEL_FAST?: string;
  OPENROUTER_MODEL_REASONING?: string;
  OPENROUTER_MODEL_CREATIVE?: string;
  AI?: { run(model: string, inputs: Record<string, unknown>): Promise<unknown> };
  TIKTOK_SESSIONS?: { get(key: string): Promise<string | null>; put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> };
  WEB_SEARCH_ENABLED?: string;
  TAVILY_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
  AI_DAILY_REQUEST_LIMIT?: string;
  AI_MONTHLY_REQUEST_LIMIT?: string;
};

type CreatorAgentTask = {
  id: string;
  user_id: string;
  input: ContentPackageInput;
  attempts: number;
  max_attempts: number;
  created_at: string;
};

type CreatorAgentProject = {
  id: string;
  createdAt: string;
  input: ContentPackageInput;
  planIdeas: string[];
  items: ContentPackageItem[];
  qualityScore: number;
  qualityIssues: Array<{ packageIndex: number; field: string; message: string }>;
  aiReview: null;
  voiceStatus: "skipped";
  voiceMessage: string;
};

const packageSchema = {
  type: "object",
  properties: {
    planIdeas: { type: "array", minItems: 3, maxItems: 3, items: { type: "string" } },
    items: {
      type: "array",
      minItems: 5,
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          titleOptions: { type: "array", minItems: 5, maxItems: 5, items: { type: "string" } },
          thumbnailTexts: { type: "array", minItems: 3, maxItems: 3, items: { type: "string" } },
          concept: { type: "string" },
          hook: { type: "string" },
          audienceFit: { type: "string" },
          format: { type: "string" },
          sequence: { type: "array", minItems: 3, maxItems: 3, items: { type: "string" } },
          payoff: { type: "string" },
          editing: { type: "string" },
          script: { type: "string" },
          caption: { type: "string" },
          hashtags: { type: "array", minItems: 8, maxItems: 8, items: { type: "string" } },
          cta: { type: "string" },
          tiktokVersion: { type: "string" },
          facebookVersion: { type: "string" },
          accuracyNote: { type: "string" },
        },
        required: ["title", "titleOptions", "thumbnailTexts", "concept", "hook", "audienceFit", "format", "sequence", "payoff", "editing", "script", "caption", "hashtags", "cta", "tiktokVersion", "facebookVersion", "accuracyNote"],
        additionalProperties: false,
      },
    },
  },
  required: ["planIdeas", "items"],
  additionalProperties: false,
};

function serviceHeaders(key: string, extra: Record<string, string> = {}): HeadersInit {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extra };
}

async function databaseRequest<T>(
  env: CreatorAgentRuntimeEnv,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Creator Agent database credentials are not configured.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("Creator Agent database timeout"), 12000);
  try {
    const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${path}`, {
      ...init,
      headers: serviceHeaders(env.SUPABASE_SERVICE_ROLE_KEY, init.headers as Record<string, string> | undefined),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 400);
      throw new Error(`Creator Agent database request failed (HTTP ${response.status}): ${detail}`);
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}

function buildPrompt(input: ContentPackageInput, previousTopics: string[]): string {
  const topic = input.topic.trim()
    ? input.topic.trim()
    : "Discover a useful, distinctive gaming creator topic for this game and audience.";
  return [
    "AUTONOMOUS CREATOR TASK",
    "You are responsible for selecting a practical content angle, planning the deliverables, and producing five ready-to-record short-form gaming content packages.",
    `Game and exact edition: ${input.game}`,
    `Creator direction: ${topic}`,
    `Audience: ${input.audience}`,
    `Platform: ${input.platform}`,
    `Target spoken duration: ${input.duration} seconds`,
    `Tone: ${input.tone}`,
    `Language: ${input.language === "my" ? "Burmese only" : "English only"}`,
    `Previously used topics to avoid repeating: ${JSON.stringify(previousTopics.slice(0, 12))}`,
    "First create three concise content strategy ideas. Then create exactly five materially different content packages.",
    "Each package must have a truthful hook, audience fit, format, exactly three recording steps, payoff, editing direction, complete natural spoken script with HOOK / MAIN CONTENT / CTA labels, caption, exactly eight unique relevant hashtags, CTA, TikTok adaptation, Facebook adaptation, and accuracy note.",
    "Never invent match events, results, hero/skill facts, patch changes, trends, or audience metrics. When the creator direction is blank, select safe evergreen ideas from the named game and label any unverified mechanic for in-game confirmation.",
    "Use only the selected language for complete sentences. Preserve official game, hero, and skill names. Keep scripts natural and appropriate for the requested duration. Do not promise virality, views, followers, or income.",
    "When only one platform is requested, leave the other platform's adaptation empty. Return JSON only.",
  ].join("\n");
}

async function getPreviousTopics(env: CreatorAgentRuntimeEnv, userId: string): Promise<string[]> {
  const query = new URLSearchParams({
    select: "game,idea",
    user_id: `eq.${userId}`,
    game: "like.AI_RESULT|CREATOR_AGENT|%",
    order: "created_at.desc",
    limit: "12",
  });
  const rows = await databaseRequest<Array<{ game: string | null; idea: string }>>(env, `content_ideas?${query}`);
  return rows.map((row) => {
    try {
      const project = JSON.parse(row.idea) as { input?: { topic?: string }; items?: Array<{ title?: string }> };
      return [
        project.input?.topic ?? "",
        ...(project.items ?? []).slice(0, 2).map((item) => item.title ?? ""),
      ].filter(Boolean).join(" / ");
    } catch {
      return row.game ?? "";
    }
  }).filter(Boolean);
}

async function saveProject(env: CreatorAgentRuntimeEnv, userId: string, project: CreatorAgentProject): Promise<void> {
  const game = `AI_RESULT|CREATOR_AGENT|${project.id}`;
  const query = new URLSearchParams({ select: "id", user_id: `eq.${userId}`, game: `eq.${game}`, limit: "1" });
  const existing = await databaseRequest<Array<{ id: string }>>(env, `content_ideas?${query}`);
  const body = JSON.stringify({ user_id: userId, game, idea: JSON.stringify(project) });
  if (existing[0]) {
    await databaseRequest(env, `content_ideas?id=eq.${encodeURIComponent(existing[0].id)}&user_id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body,
    });
  } else {
    await databaseRequest(env, "content_ideas", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body,
    });
  }
}

async function updateTask(
  env: CreatorAgentRuntimeEnv,
  task: CreatorAgentTask,
  workerId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${task.id}`,
    status: "eq.running",
    locked_by: `eq.${workerId}`,
  });
  await databaseRequest(env, `creator_agent_tasks?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString(), locked_at: null, locked_by: null }),
  });
}

class CreatorAgentQuotaDeferredError extends Error {
  constructor() {
    super("AI quota reserve is not available for this daily Creator Agent run.");
    this.name = "CreatorAgentQuotaDeferredError";
  }
}

function configuredLimit(value: string | undefined, fallback: number): number {
  return value && /^\d+$/.test(value) ? Math.max(1, Number(value)) : fallback;
}

function utcDayStart(date: Date): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())).toISOString();
}

function utcMonthStart(date: Date): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString();
}

async function countUserAiUsage(env: CreatorAgentRuntimeEnv, userId: string, since: string): Promise<number> {
  const query = new URLSearchParams({
    select: "id",
    user_id: `eq.${userId}`,
    created_at: `gte.${since}`,
    task: "not.like.peer-review-*",
    limit: "1000",
  });
  const rows = await databaseRequest<Array<{ id: number }>>(env, `ai_usage_events?${query}`);
  return rows.length;
}

async function countCreatorAgentRequests(env: CreatorAgentRuntimeEnv, userId: string, since: string): Promise<number> {
  const query = new URLSearchParams({
    select: "id",
    user_id: `eq.${userId}`,
    created_at: `gte.${since}`,
    limit: "1000",
  });
  const rows = await databaseRequest<Array<{ id: string }>>(env, `creator_agent_task_usage?${query}`);
  return rows.length;
}

async function recordCreatorAgentRequest(
  env: CreatorAgentRuntimeEnv,
  task: CreatorAgentTask,
  workerId: string,
  requestIndex: number,
): Promise<void> {
  await databaseRequest(env, "creator_agent_task_usage?on_conflict=task_id,worker_id,request_index", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({
      task_id: task.id,
      user_id: task.user_id,
      worker_id: workerId,
      request_index: requestIndex,
    }),
  });
}

async function assertUserAiBudget(env: CreatorAgentRuntimeEnv, task: CreatorAgentTask): Promise<void> {
  const now = new Date();
  const [dailyUsage, monthlyUsage, dailyCreatorRequests, monthlyCreatorRequests] = await Promise.all([
    countUserAiUsage(env, task.user_id, utcDayStart(now)),
    countUserAiUsage(env, task.user_id, utcMonthStart(now)),
    countCreatorAgentRequests(env, task.user_id, utcDayStart(now)),
    countCreatorAgentRequests(env, task.user_id, utcMonthStart(now)),
  ]);
  const dailyLimit = configuredLimit(env.AI_DAILY_REQUEST_LIMIT, 30);
  const monthlyLimit = configuredLimit(env.AI_MONTHLY_REQUEST_LIMIT, 500);
  if (dailyUsage + dailyCreatorRequests >= dailyLimit || monthlyUsage + monthlyCreatorRequests >= monthlyLimit) {
    throw new CreatorAgentQuotaDeferredError();
  }
}

function nextUtcDay(): string {
  const next = new Date();
  next.setUTCHours(24, 5, 0, 0);
  return next.toISOString();
}
async function executeTask(env: CreatorAgentRuntimeEnv, task: CreatorAgentTask, workerId: string): Promise<CreatorAgentProject> {
  const previousTopics = await getPreviousTopics(env, task.user_id);
  const prompt = buildPrompt(task.input, previousTopics);
  let providerRequestIndex = 0;
  const onProviderRequest = async () => {
    await assertUserAiBudget(env, task);
    providerRequestIndex += 1;
    await recordCreatorAgentRequest(env, task, workerId, providerRequestIndex);
  };
  const generated = await askJson<{ planIdeas: string[]; items: ContentPackageItem[] }>(
    prompt,
    "content-package",
    packageSchema,
    {
      language: task.input.language,
      runtimeEnv: env,
      skipAppRateLimits: false,
      onProviderRequest,
    },
  );

  let items = generated.items;
  let quality = reviewCreatorPackages(items, task.input);
  if (!quality.passed) {
    const repairPrompt = [
      prompt,
      "BOUNDED QUALITY REPAIR: revise the five packages once, preserving their distinct concepts and creator brief.",
      `Detected issues: ${JSON.stringify(quality.issues)}`,
      `Original packages: ${JSON.stringify(items)}`,
      "Fix every listed structural, duration, duplicate, and platform-adaptation issue. Do not invent game facts. Return a complete replacement JSON object with planIdeas and items.",
    ].join("\n\n");
    const repaired = await askJson<{ planIdeas: string[]; items: ContentPackageItem[] }>(
      repairPrompt,
      "content-package",
      packageSchema,
      { language: task.input.language, runtimeEnv: env, skipAppRateLimits: false, onProviderRequest },
    );
    items = repaired.items;
    quality = reviewCreatorPackages(items, task.input);
  }

  const project: CreatorAgentProject = {
    id: task.id,
    createdAt: task.created_at,
    input: task.input,
    planIdeas: generated.planIdeas.slice(0, 3),
    items,
    qualityScore: quality.score,
    qualityIssues: quality.issues,
    aiReview: null,
    voiceStatus: "skipped",
    voiceMessage: "Voice Over ကို Background Agent မှ မထုတ်လုပ်ရသေးပါ။ App ထဲမှ project ကိုဖွင့်ပြီး Voice Over ကို ဆက်လုပ်နိုင်ပါသည်။",
  };
  await saveProject(env, task.user_id, project);
  return project;
}

export async function runCreatorAgentAutomation(rawEnv: unknown): Promise<{
  scheduled: number;
  claimed: boolean;
  processed: number;
  completed: number;
  retryQueued: number;
  failed: number;
  status: "completed" | "retry_queued" | "failed" | "idle" | "skipped";
}> {
  const env = rawEnv as CreatorAgentRuntimeEnv;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.warn("Creator Agent automation skipped: Supabase service credentials are unavailable.");
    return { scheduled: 0, claimed: false, processed: 0, completed: 0, retryQueued: 0, failed: 0, status: "skipped" };
  }

  const scheduledRows = await databaseRequest<number | Array<{ schedule_due_creator_agent_tasks: number }>>(
    env,
    "rpc/schedule_due_creator_agent_tasks",
    { method: "POST", body: "{}" },
  );
  const scheduled = typeof scheduledRows === "number"
    ? scheduledRows
    : Array.isArray(scheduledRows) ? Number(scheduledRows[0]?.schedule_due_creator_agent_tasks ?? 0) : 0;

  let processed = 0;
  let completed = 0;
  let retryQueued = 0;
  let failed = 0;

  // Process a small sequential batch so the scheduled worker can drain a
  // backlog without creating concurrent quota races for the same user.
  for (let index = 0; index < 2; index += 1) {
    const workerId = `creator-agent-${crypto.randomUUID()}`;
    const claimedRows = await databaseRequest<CreatorAgentTask[]>(
      env,
      "rpc/claim_creator_agent_task",
      { method: "POST", body: JSON.stringify({ p_worker_id: workerId }) },
    );
    const task = claimedRows[0];
    if (!task) break;
    processed += 1;

    try {
      const project = await executeTask(env, task, workerId);
      await updateTask(env, task, workerId, {
        status: "completed",
        result: project,
        error: null,
        completed_at: new Date().toISOString(),
      });
      completed += 1;
      console.info("Creator Agent task completed", { taskId: task.id, userId: task.user_id, qualityScore: project.qualityScore });
    } catch (error) {
      const message = error instanceof Error ? error.message.replace(/https?:\/\/[^\s]+/g, "[upstream URL]").slice(0, 700) : "Unknown Creator Agent execution error.";
      const quotaDeferred = error instanceof CreatorAgentQuotaDeferredError;
      const retry = quotaDeferred || task.attempts < task.max_attempts;
      await updateTask(env, task, workerId, {
        status: retry ? "queued" : "failed",
        error: message,
        attempts: quotaDeferred ? 0 : task.attempts,
        run_after: quotaDeferred ? nextUtcDay() : retry ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : new Date().toISOString(),
      });
      if (retry) retryQueued += 1;
      else failed += 1;
      console.error("Creator Agent task failed", {
        taskId: task.id,
        attempt: task.attempts,
        retry,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }

  const status = failed > 0 ? "failed" : retryQueued > 0 ? "retry_queued" : processed > 0 ? "completed" : "idle";
  return { scheduled, claimed: processed > 0, processed, completed, retryQueued, failed, status };
}
