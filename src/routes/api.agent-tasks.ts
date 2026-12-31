import { createFileRoute } from "@tanstack/react-router";
import type { QueueOverview, QueueTaskSummary } from "@/lib/agent-team-local";
import bundledTasksJson from "../../.github/agents/tasks.json";
import bundledStateJson from "../../.github/agents/state.json";

const REPOSITORY = "yupn427-hash/burma-gameplay-creator";
const TASK_MARKER = "<!-- ai-agent-task -->";
const RUN_MARKER = "<!-- agent-task-run-v1 -->";

type SupabaseEnv = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string; SUPABASE_PUBLISHABLE_KEY?: string; AI_USAGE_ADMIN_EMAILS?: string };
function supabaseEnv(request: Request): SupabaseEnv {
  const bindings = (request as Request & { runtime?: { cloudflare?: { env?: SupabaseEnv } } }).runtime?.cloudflare?.env ?? {};
  const proc = typeof process !== "undefined" ? process.env : {};
  return {
    SUPABASE_URL: bindings.SUPABASE_URL ?? proc.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: bindings.SUPABASE_SERVICE_ROLE_KEY ?? proc.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_PUBLISHABLE_KEY: bindings.SUPABASE_PUBLISHABLE_KEY ?? proc.SUPABASE_PUBLISHABLE_KEY,
    AI_USAGE_ADMIN_EMAILS: bindings.AI_USAGE_ADMIN_EMAILS ?? proc.AI_USAGE_ADMIN_EMAILS,
  };
}
// Admin-only: verify Supabase session, then require AI admin registry / bootstrap list.
async function authenticateAdminUser(request: Request): Promise<{ id: string; email: string } | null> {
  const header = request.headers.get("Authorization")?.trim() ?? "";
  const accessToken = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (accessToken.length < 20) return null;
  const env = supabaseEnv(request);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const base = env.SUPABASE_URL.replace(/\/$/, "");
  const authRes = await fetch(base + "/auth/v1/user", {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + accessToken },
  });
  if (!authRes.ok) return null;
  const user = await authRes.json() as { id?: string; email?: string };
  if (!user.id || !user.email) return null;
  const root = (env.AI_USAGE_ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (root.includes(user.email.toLowerCase())) return { id: user.id, email: user.email };
  const rowsRes = await fetch(base + "/rest/v1/ai_usage_admins?select=email", {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!rowsRes.ok) return null;
  const rows = await rowsRes.json() as Array<{ email: string }>;
  return rows.some((row) => row.email.toLowerCase() === user.email!.toLowerCase())
    ? { id: user.id, email: user.email }
    : null;
}

const json = (value: unknown, status = 200) => Response.json(value, {
  status,
  headers: { "Cache-Control": "no-store" },
});

type AgentEnv = { GITHUB_AGENT_TOKEN?: string };
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: AgentEnv } } };
type GitHubIssue = {
  number: number;
  title: string;
  body?: string | null;
  state: string;
  created_at: string;
  updated_at: string;
  html_url: string;
  comments_url: string;
  closed_at?: string | null;
};
type GitHubComment = { body?: string | null; created_at: string; html_url?: string };
type GitHubPull = { html_url: string; state: string; merged_at?: string | null };
class GitHubApiError extends Error {
  constructor(readonly status: number, readonly message: string, readonly retryAfter: string | null, readonly rateLimitRemaining: string | null, readonly requestId: string | null, readonly contentType: string | null, readonly path: string) { super("GitHub API request failed: " + status); }
}

type RawQueueFile = {
  tasks?: Array<{
    id?: unknown;
    title?: unknown;
    status?: unknown;
    priority?: unknown;
    dependencies?: unknown;
    checkpoint?: unknown;
    updated_at?: unknown;
    completed_at?: unknown;
  }>;
};

type RawStateFile = {
  current_stage?: unknown;
  active_task?: unknown;
  last_checkpoint?: { at?: unknown; summary?: unknown } | null;
};

function readToken(request: Request): string | undefined {
  const env = (request as RuntimeRequest).runtime?.cloudflare?.env ?? {};
  return env.GITHUB_AGENT_TOKEN ?? (typeof process !== "undefined" ? process.env["GITHUB_AGENT_TOKEN"] : undefined);
}

function buildQueueOverview(parsedQueue: RawQueueFile, parsedState: RawStateFile): QueueOverview {
  const rawTasks = Array.isArray(parsedQueue.tasks) ? parsedQueue.tasks : [];

  const tasks: QueueTaskSummary[] = rawTasks
    .filter((item) => typeof item?.id === "string" && typeof item?.title === "string")
    .map((item) => ({
      id: String(item.id),
      title: String(item.title),
      status: typeof item.status === "string" ? item.status : "queued",
      priority: typeof item.priority === "number" ? item.priority : 0,
      dependencies: Array.isArray(item.dependencies)
        ? item.dependencies.filter((dep): dep is string => typeof dep === "string")
        : [],
      checkpoint: typeof item.checkpoint === "string" ? item.checkpoint : "",
      updatedAt: typeof item.updated_at === "string"
        ? item.updated_at
        : (typeof item.completed_at === "string" ? item.completed_at : null),
    }))
    .sort((a, b) => {
      const order = (status: string) =>
        status === "in_progress" ? 0 : status === "queued" ? 1 : status === "blocked" ? 2 : 3;
      return order(a.status) - order(b.status) || b.priority - a.priority;
    });

  return {
    totalTasks: tasks.length,
    completedTasks: tasks.filter((item) => item.status === "completed").length,
    queuedTasks: tasks.filter((item) => item.status === "queued").length,
    inProgressTasks: tasks.filter((item) => item.status === "in_progress").length,
    blockedTasks: tasks.filter((item) => item.status === "blocked").length,
    currentStage: typeof parsedState.current_stage === "number" ? parsedState.current_stage : null,
    activeTask: typeof parsedState.active_task === "string" ? parsedState.active_task : null,
    lastCheckpointAt: typeof parsedState.last_checkpoint?.at === "string" ? parsedState.last_checkpoint.at : null,
    lastCheckpointSummary: typeof parsedState.last_checkpoint?.summary === "string"
      ? parsedState.last_checkpoint.summary
      : null,
    tasks,
  };
}

export async function readRepoQueueOverview(): Promise<QueueOverview | null> {
  if (typeof process !== "undefined" && Boolean(process.versions?.node)) {
    try {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const agentsDir = path.join(process.cwd(), ".github", "agents");
      const [queueRaw, stateRaw] = await Promise.all([
        fs.readFile(path.join(agentsDir, "tasks.json"), "utf8"),
        fs.readFile(path.join(agentsDir, "state.json"), "utf8").catch(() => "{}"),
      ]);
      return buildQueueOverview(
        JSON.parse(queueRaw) as RawQueueFile,
        JSON.parse(stateRaw) as RawStateFile,
      );
    } catch {
      // Fall back to bundled JSON snapshot if filesystem access is unavailable.
    }
  }
  try {
    return buildQueueOverview(
      bundledTasksJson as unknown as RawQueueFile,
      bundledStateJson as unknown as RawStateFile,
    );
  } catch {
    return null;
  }
}

async function github<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("https://api.github.com/repos/" + REPOSITORY + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "Burma-Gameplay-Creator-Agent/1.0",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    let message = "";
    try {
      const raw = await response.text();
      try {
        const payload = JSON.parse(raw) as { message?: unknown; documentation_url?: unknown };
        if (typeof payload.message === "string") message = payload.message.slice(0, 300);
        if (!message && typeof payload.documentation_url === "string") message = payload.documentation_url.slice(0, 200);
      } catch {
        message = raw.replace(/\s+/g, " ").trim().slice(0, 200);
      }
    } catch { /* Keep diagnostics metadata when the upstream body is unavailable. */ }
    throw new GitHubApiError(response.status, message, response.headers.get("retry-after"), response.headers.get("x-ratelimit-remaining"), response.headers.get("x-github-request-id"), response.headers.get("content-type"), path);
  }
  return await response.json() as T;
}

async function authorize(request: Request) {
  const auth = await authenticateAdminUser(request);
  if (!auth) return { response: json({ error: "အကောင့်ဝင်ပြီးမှ အသုံးပြုနိုင်ပါသည်။" }, 401) } as const;
  const token = readToken(request);
  if (!token) {
    return { response: json({ error: "Agent Task ချိတ်ဆက်မှု မပြီးသေးပါ။ Server မှာ GITHUB_AGENT_TOKEN ကို သတ်မှတ်ရန် လိုအပ်ပါသည်။" }, 503) } as const;
  }
  return { auth, token } as const;
}

export function extractIssueRunMetadata(issue: GitHubIssue, comments: GitHubComment[]) {
  const reversedComments = [...comments].reverse();
  const latestBody = comments.at(-1)?.body ?? "";
  const runComment = reversedComments.find((comment) =>
    (comment.body ?? "").includes(RUN_MARKER) ||
    (comment.body ?? "").includes("queue-attempt-task:") ||
    /workflow run\s+[1-9][0-9]*/i.test(comment.body ?? ""),
  );
  const runBody = runComment?.body ?? "";
  const runId = runBody.match(/run_id:\s*([1-9][0-9]*)/)?.[1]
    ?? runBody.match(/workflow run\s+([1-9][0-9]*)/i)?.[1]
    ?? runBody.match(/actions\/runs\/([1-9][0-9]*)/)?.[1]
    ?? null;
  const taskId = runBody.match(/task_id:\s*([A-Za-z0-9._:-]{3,128})/)?.[1]
    ?? runBody.match(/queue-attempt-task:([A-Za-z0-9._:-]{3,128});/)?.[1]
    ?? "app-issue-" + issue.number;
  const attemptCount = Number(
    runBody.match(/attempt_count:\s*([1-4])/)?.[1]
    ?? runBody.match(/attempt:([1-4]);/)?.[1]
    ?? "1",
  );
  const prUrl = reversedComments
    .map((comment) => (comment.body ?? "").match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0])
    .find(Boolean)
    ?? (issue.body ?? "").match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0]
    ?? null;
  return { latestBody, runId, taskId, attemptCount, prUrl };
}

export function summarizeIssueTaskStatus(
  issue: Pick<GitHubIssue, "state">,
  comments: GitHubComment[],
  prState: { merged: boolean; state: string | null },
  prUrl: string | null,
) {
  const reversedBodies = [...comments].reverse().map((comment) => comment.body ?? "");
  const latestBody = comments.at(-1)?.body ?? "";
  const failure = latestBody.includes("Agent task failure checkpoint");
  const clarification = latestBody.includes("PM Agent needs clarification");
  const blockedByArchitect = latestBody.includes("Architect Agent BLOCKED")
    || latestBody.includes("Deterministic Architect BLOCKED");
  const autoMergedDeployed = reversedBodies.some((body) =>
    body.includes("Auto-merged PR") && body.includes("triggered Build and deploy to Cloudflare Workers"));
  const autoMergedDeployFailed = reversedBodies.some((body) =>
    body.includes("Auto-merged PR") && body.includes("triggering deploy-cloudflare.yml failed"));
  const autoMergeWaiting = latestBody.includes("Auto-merge enabled / awaiting");
  const autoMergePaused = latestBody.includes("Guarded auto-merge paused");
  const autoMergeProceeding = latestBody.includes("proceeding to guarded auto-merge and Cloudflare deployment verification");

  const status = autoMergedDeployed
    ? "Auto-Merge ပြီး Cloudflare Deploy တင်နေသည်"
    : autoMergedDeployFailed
      ? "Auto-Merge ပြီး (Cloudflare Deploy ပြန်စစ်ရန် လို)"
      : prState.merged
        ? "ပြင်ဆင်မှု Merge ပြီးစီး"
        : issue.state === "closed"
          ? "Task ပိတ်ထားသည်"
          : autoMergePaused
            ? "PR Check မအောင်မြင်သဖြင့် Auto-Merge ရပ်ထားသည်"
            : autoMergeWaiting
              ? "Auto-Merge စောင့်ဆိုင်းနေသည်"
              : autoMergeProceeding
                ? "PR ဖွင့်ပြီး Auto-Merge & Deploy ဆက်လုပ်နေသည်"
                : prUrl && prState.state === "open"
                  ? "ပြင်ဆင်ချက် PR ဖွင့်ပြီး စစ်ဆေးရန် အသင့်"
                  : blockedByArchitect
                    ? "Architect Gate မှ ပြန်လည်စစ်ဆေးရန် ရပ်ထားသည်"
                    : clarification
                      ? "PM Agent မှ အသေးစိတ် ထပ်မေးထားသည်"
                      : failure
                        ? "Quota သို့မဟုတ် Error ကြောင့် ခေတ္တရပ်နား"
                        : "Task လက်ခံပြီး Agent Team လုပ်ဆောင်မှုကို စောင့်ကြည့်နေသည်";

  const detail = failure
    ? (latestBody.match(/Detail:\s*(.+)/)?.[1] ?? "Agent workflow မှ အမှားမှတ်တမ်း ရရှိထားပါသည်။").slice(0, 240)
    : autoMergedDeployed
      ? "Low-risk PR ကို Auto-Merge လုပ်ပြီး Cloudflare Workers Deployment စတင်ထားပါသည်။"
      : autoMergedDeployFailed
        ? "PR ကို Merge လုပ်ပြီးသော်လည်း Cloudflare Deploy workflow ကို ကိုယ်တိုင်ပြန်စစ်ရန် လိုအပ်ပါသည်။"
        : autoMergePaused
          ? "PR Check တစ်ခုခု မအောင်မြင်သေးသဖြင့် Auto-Merge ကို ခေတ္တရပ်ထားပါသည်။"
          : autoMergeProceeding
            ? "QA နှင့် Security Gate အောင်မြင်ပြီး PR ဖွင့်ထားကာ Auto-Merge & Cloudflare Deploy ဆက်လုပ်နေပါသည်။"
            : prUrl
              ? "Agent Team က ပြင်ဆင်ချက် PR ဖွင့်ထားပါသည်။"
              : latestBody.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").trim().slice(0, 240);

  return {
    status,
    detail: detail || "Task ကို Agent Team သို့ ပို့ထားပါသည်။",
  };
}

async function runWorkspaceAutonomousTask(task: string) {
  const ranAt = new Date().toISOString();
  try {
    if (typeof process === "undefined" || !process.versions?.node) {
      return {
        ranOnServer: false,
        auditedRoutes: 0,
        matchedFiles: [] as string[],
        matchedTests: [] as string[],
        findingsCount: 0,
        topFindings: [] as Array<{ severity: string; file: string; summary: string }>,
        plannedTaskCount: 0,
        nextActionLabel: "Cloudflare Edge mode: open GitHub link to execute workflow.",
        ranAt,
      };
    }
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const cwd = process.cwd();
    const loopPath = path.join(cwd, ".github", "agents", "autonomous-agent-loop.mjs");
    const auditPath = path.join(cwd, ".github", "agents", "app-route-audit.mjs");
    await fs.access(loopPath);
    await fs.access(auditPath);

    const loopModule = await import(/* @vite-ignore */ pathToFileURL(loopPath).href) as {
      runAutonomousCycle: (opts: { mode: string; goal: string; cwd: string }) => Promise<{
        discovery?: { primaryFiles?: string[]; reviewFiles?: string[]; readOnlyProtected?: boolean };
        plannedTasks?: Array<{ id?: string; title?: string; status?: string }>;
      }>;
    };
    const auditModule = await import(/* @vite-ignore */ pathToFileURL(auditPath).href) as {
      runStaticAppAudit: (cwd: string) => Promise<{
        routesScanned?: number;
        findings?: Array<{ severity?: string; file?: string; summary?: string }>;
      }>;
    };

    const [cycle, audit] = await Promise.all([
      loopModule.runAutonomousCycle({ mode: "plan", goal: task, cwd }),
      auditModule.runStaticAppAudit(cwd),
    ]);

    const matchedFiles = Array.isArray(cycle.discovery?.primaryFiles) ? cycle.discovery.primaryFiles : [];
    const reviewFiles = Array.isArray(cycle.discovery?.reviewFiles) ? cycle.discovery.reviewFiles : [];
    const matchedTests = reviewFiles.filter((file) => /\.(?:test|spec)\./i.test(file));
    const allFindings = Array.isArray(audit.findings) ? audit.findings : [];
    const relevantFindings = allFindings.filter(
      (item) => matchedFiles.includes(String(item.file || "")) || reviewFiles.includes(String(item.file || "")),
    );
    const chosenFindings = (relevantFindings.length > 0 ? relevantFindings : allFindings)
      .slice(0, 4)
      .map((item) => ({
        severity: String(item.severity || "info"),
        file: String(item.file || ""),
        summary: String(item.summary || ""),
      }));

    return {
      ranOnServer: true,
      auditedRoutes: Number(audit.routesScanned) || 0,
      matchedFiles,
      matchedTests,
      findingsCount: allFindings.length,
      topFindings: chosenFindings,
      plannedTaskCount: Array.isArray(cycle.plannedTasks) ? cycle.plannedTasks.length : 0,
      nextActionLabel: cycle.discovery?.readOnlyProtected
        ? "Subtitle Studio is read-only protected (audit only)."
        : matchedFiles.length > 0
          ? `Ready (${matchedFiles.length} file(s), ${matchedTests.length} test(s) matched)`
          : "No direct editable files matched; refine goal or run via GitHub.",
      ranAt,
    };
  } catch {
    return {
      ranOnServer: false,
      auditedRoutes: 0,
      matchedFiles: [] as string[],
      matchedTests: [] as string[],
      findingsCount: 0,
      topFindings: [] as Array<{ severity: string; file: string; summary: string }>,
      plannedTaskCount: 0,
      nextActionLabel: "Local server runner unavailable; use GitHub Issue launcher.",
      ranAt,
    };
  }
}

export const Route = createFileRoute("/api/agent-tasks")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const queue = await readRepoQueueOverview();
          const token = readToken(request);
          const githubConfigured = Boolean(token);

          const hasAuthHeader = Boolean(request.headers.get("Authorization")?.trim());
          if (url.searchParams.get("scope") === "queue" || !hasAuthHeader) {
            return json({
              tasks: [],
              queue,
              githubConfigured,
              signedIn: false,
            });
          }

          const auth = await authenticateAdminUser(request);
          if (!auth) {
            return json({
              error: "အကောင့်ဝင်ပြီးမှ GitHub Task များကို ကြည့်နိုင်ပါသည်။",
              tasks: [],
              queue,
              githubConfigured,
              signedIn: false,
            }, 401);
          }

          if (!token) {
            return json({
              tasks: [],
              queue,
              githubConfigured: false,
              signedIn: true,
              notice: "Server မှာ GITHUB_AGENT_TOKEN မသတ်မှတ်ရသေးသဖြင့် Local Workspace Mode ဖြင့် Task Plan များကို ဖန်တီးစစ်ဆေးနိုင်ပါသည်။",
            });
          }

          const issues = await github<GitHubIssue[]>(token, "/issues?state=all&per_page=30&sort=created&direction=desc");
          const marker = "<!-- app-agent-task-user:" + auth.id + " -->";
          const ownTasks = issues.filter((issue) => !("pull_request" in issue) && (issue.body ?? "").includes(marker)).slice(0, 12);
          const reports = await Promise.all(ownTasks.map(async (issue) => {
            const comments = await github<GitHubComment[]>(token, "/issues/" + issue.number + "/comments?per_page=30");
            const latest = comments.at(-1);
            const { runId, taskId, attemptCount, prUrl } = extractIssueRunMetadata(issue, comments);
            let merged = false;
            let prState: string | null = null;
            if (prUrl) {
              const match = prUrl.match(/\/pull\/(\d+)/);
              if (match) {
                try {
                  const pr = await github<GitHubPull>(token, "/pulls/" + match[1]);
                  merged = Boolean(pr.merged_at);
                  prState = pr.state;
                } catch { /* The report remains useful if PR metadata is temporarily unavailable. */ }
              }
            }
            const { status, detail } = summarizeIssueTaskStatus(
              issue,
              comments,
              { merged, state: prState },
              prUrl,
            );
            return {
              number: issue.number,
              title: issue.title,
              status,
              detail: detail || "Task ကို Agent Team သို့ ပို့ထားပါသည်။",
              createdAt: issue.created_at,
              updatedAt: latest?.created_at ?? issue.updated_at,
              issueUrl: issue.html_url,
              pullRequestUrl: prUrl,
              taskId,
              runId,
              attemptCount,
            };
          }));
          return json({ tasks: reports, queue, githubConfigured: true, signedIn: true });
        } catch (error) {
          console.error("Agent task report request failed", error instanceof Error ? error.message : "Unknown error");
          const queue = await readRepoQueueOverview();
          return json({
            error: "Task အခြေအနေကို ယခုဖတ်မရပါ။ ခဏနေပြီး ပြန်ကြိုးစားပါ။",
            queue,
          }, 502);
        }
      },
      POST: async ({ request }) => {
        try {
          const body = await request.json() as { task?: unknown; mode?: unknown };
          const task = typeof body.task === "string" ? body.task.trim() : "";
          const mode = typeof body.mode === "string" ? body.mode.trim() : "github";

          if (task.length < 5 || task.length > 4000) {
            return json({ error: "Task ကို အနည်းဆုံး ၅ လုံးနှင့် အများဆုံး ၄,၀၀၀ လုံးအတွင်း ရေးပေးပါ။" }, 400);
          }

          if (/\b(?:AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|gsk_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,})\b/.test(task)) {
            return json({ error: "API key သို့မဟုတ် Secret စာသားများ မထည့်ပါနှင့်။" }, 400);
          }

          if (mode === "workspace-run") {
            const admin = await authenticateAdminUser(request);
            if (!admin) return json({ error: "Admin အကောင့်ဝင်ပြီးမှ အသုံးပြုနိုင်ပါသည်။" }, 401);
            const execution = await runWorkspaceAutonomousTask(task);
            return json({ execution });
          }

          const access = await authorize(request);
          if ("response" in access) return access.response;
          const issues = await github<GitHubIssue[]>(access.token, "/issues?state=all&per_page=100&sort=created&direction=desc");
          const marker = "<!-- app-agent-task-user:" + access.auth.id + " -->";
          const recentCount = issues.filter((issue) => (issue.body ?? "").includes(marker)
            && Date.now() - Date.parse(issue.created_at) < 60 * 60 * 1000).length;
          if (recentCount >= 3) return json({ error: "တစ်နာရီအတွင်း Task ၃ ခုသာ ပို့နိုင်ပါသည်။ နောက်မှ ထပ်ကြိုးစားပါ။" }, 429);
          const firstLine = task.split("\n").map((line) => line.trim()).find(Boolean) ?? "New Agent Task";
          const title = "[App Task] " + firstLine.replace(/[\r\t]+/g, " ").slice(0, 90);
          const issue = await github<GitHubIssue>(access.token, "/issues", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title,
              body: TASK_MARKER + "\n" + marker + "\n\n" + task,
            }),
          });
          return json({
            task: {
              number: issue.number,
              title: issue.title,
              status: "Task လက်ခံပြီး Agent Team သို့ ပို့ပြီးပါပြီ",
              detail: "Task ကို GitHub Issue အဖြစ် မှတ်တမ်းတင်ပြီး Agent Team အလိုအလျောက် စတင်ရန် ပို့ထားပါသည်။",
              createdAt: issue.created_at,
              updatedAt: issue.updated_at,
              issueUrl: issue.html_url,
              pullRequestUrl: null,
              taskId: "app-issue-" + issue.number,
              runId: null,
              attemptCount: 1,
            },
          }, 201);
        } catch (error) {
          if (error instanceof GitHubApiError) {
            console.error("Agent task GitHub API failure", { status: error.status, path: error.path, requestId: error.requestId, contentType: error.contentType, rateLimitRemaining: error.rateLimitRemaining });
            const rateLimited = error.status === 403 && (error.retryAfter !== null || error.rateLimitRemaining === "0" || /rate limit|abuse detection|secondary rate/i.test(error.message));
            const errorMessage = rateLimited
              ? "GitHub API အသုံးပြုမှုကန့်သတ်ချက်ကြောင့် ခေတ္တပိတ်ထားပါသည်။ ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ။"
              : error.status === 403
                ? "GitHub က ခွင့်ပြုချက်ကို ငြင်းပယ်ထားပါသည်။ API အဆင့်: " + error.path + "။ အကြောင်းရင်း: " + (error.message || "GitHub က တုံ့ပြန်စာသား မပေးပါ။ Request ID: " + (error.requestId ?? "မရရှိပါ") + "။ Content-Type: " + (error.contentType ?? "မရရှိပါ"))
                : error.status === 401
                  ? "GitHub Token ကို အတည်မပြုနိုင်ပါ။ Cloudflare Secret ထဲက Token ကို ပြန်စစ်ပါ။"
                  : error.status === 404
                    ? "GitHub Repository ကို မတွေ့ပါ သို့မဟုတ် Token မှ ဝင်ခွင့်မရှိပါ။ Repository access ကို စစ်ပါ။"
                    : error.status === 422
                      ? "GitHub က Task အချက်အလက်ကို လက်မခံပါ။ GitHub ပြန်ပေးသော အကြောင်းရင်း: " + (error.message || "Validation error")
                      : error.status === 429
                        ? "GitHub API အသုံးပြုမှုကန့်သတ်ချက် ပြည့်နေပါသည်။ နောက်မှ ပြန်ကြိုးစားပါ။"
                        : "GitHub ချိတ်ဆက်မှု မအောင်မြင်ပါ။ HTTP " + error.status;
            return json({ error: errorMessage }, 502);
          }
          console.error("Agent task submission failed", error instanceof Error ? error.message : "Unknown error");
          return json({ error: "Server သို့မဟုတ် အကောင့်အတည်ပြုမှု ပြဿနာ ဖြစ်နေပါသည်။ Cloudflare Logs ကို စစ်ဆေးရန် လိုအပ်ပါသည်။" }, 502);
        }
      },
    },
  },
});
