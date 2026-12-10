import { createFileRoute } from "@tanstack/react-router";
import { authenticateSubtitleUser, subtitleRuntimeEnv } from "@/lib/subtitle-jobs.server";

const REPOSITORY = "yupn427-hash/burma-gameplay-creator";
const TASK_MARKER = "<!-- ai-agent-task -->";
const RUN_MARKER = "<!-- agent-task-run-v1 -->";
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
  const auth = await authenticateSubtitleUser(request, subtitleRuntimeEnv(request));
  if (!auth) return { response: json({ error: "အကောင့်ဝင်ပြီးမှ အသုံးပြုနိုင်ပါသည်။" }, 401) } as const;
  const env = (request as RuntimeRequest).runtime?.cloudflare?.env ?? {};
  if (!env.GITHUB_AGENT_TOKEN) {
    return { response: json({ error: "Agent Task ချိတ်ဆက်မှု မပြီးသေးပါ။ Server မှာ GITHUB_AGENT_TOKEN ကို သတ်မှတ်ရန် လိုအပ်ပါသည်။" }, 503) } as const;
  }
  return { auth, token: env.GITHUB_AGENT_TOKEN } as const;
}

export const Route = createFileRoute("/api/agent-tasks")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const access = await authorize(request);
          if ("response" in access) return access.response;
          const issues = await github<GitHubIssue[]>(access.token, "/issues?state=all&per_page=30&sort=created&direction=desc");
          const marker = "<!-- app-agent-task-user:" + access.auth.id + " -->";
          const ownTasks = issues.filter((issue) => !("pull_request" in issue) && (issue.body ?? "").includes(marker)).slice(0, 12);
          const reports = await Promise.all(ownTasks.map(async (issue) => {
            const comments = await github<GitHubComment[]>(access.token, "/issues/" + issue.number + "/comments?per_page=30");
            const latest = comments.at(-1);
            const runComment = [...comments].reverse().find((comment) => (comment.body ?? "").includes(RUN_MARKER));
            const runBody = runComment?.body ?? "";
            const runId = runBody.match(/run_id:\s*([1-9][0-9]*)/)?.[1] ?? null;
            const taskId = runBody.match(/task_id:\s*([A-Za-z0-9._:-]{3,128})/)?.[1] ?? "app-issue-" + issue.number;
            const attemptCount = Number(runBody.match(/attempt_count:\s*([1-4])/)?.[1] ?? "1");
            const latestBody = latest?.body ?? "";
            const failure = latestBody.includes("Agent task failure checkpoint");
            const prUrl = latestBody.match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0]
              ?? (issue.body ?? "").match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/)?.[0]
              ?? null;
            let merged = false;
            let prState: string | null = null;
            if (prUrl) {
              const match = prUrl.match(/\/pull\/(\d+)/);
              if (match) {
                try {
                  const pr = await github<GitHubPull>(access.token, "/pulls/" + match[1]);
                  merged = Boolean(pr.merged_at);
                  prState = pr.state;
                } catch { /* The report remains useful if PR metadata is temporarily unavailable. */ }
              }
            }
            const status = issue.state === "closed"
              ? "Task ပိတ်ထားသည်"
              : merged
                ? "ပြင်ဆင်မှု Merge ပြီးစီး"
                : prUrl && prState === "open"
                  ? "ပြင်ဆင်ချက် PR ဖွင့်ပြီး စစ်ဆေးရန် အသင့်"
                  : failure
                    ? "Quota သို့မဟုတ် Error ကြောင့် ခေတ္တရပ်နား"
                    : "Task လက်ခံပြီး Agent Team လုပ်ဆောင်မှုကို စောင့်ကြည့်နေသည်";
            const detail = failure
              ? (latestBody.match(/Detail:\s*(.+)/)?.[1] ?? "Agent workflow မှ အမှားမှတ်တမ်း ရရှိထားပါသည်။").slice(0, 240)
              : prUrl
                ? "Agent Team က ပြင်ဆင်ချက် PR ဖွင့်ထားပါသည်။"
                : latestBody.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").trim().slice(0, 240);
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
          return json({ tasks: reports });
        } catch (error) {
          console.error("Agent task report request failed", error instanceof Error ? error.message : "Unknown error");
          return json({ error: "Task အခြေအနေကို ယခုဖတ်မရပါ။ ခဏနေပြီး ပြန်ကြိုးစားပါ။" }, 502);
        }
      },
      POST: async ({ request }) => {
        try {
          const access = await authorize(request);
          if ("response" in access) return access.response;
          const body = await request.json() as { task?: unknown };
          const task = typeof body.task === "string" ? body.task.trim() : "";
          if (task.length < 5 || task.length > 4000) {
            return json({ error: "Task ကို အနည်းဆုံး ၅ လုံးနှင့် အများဆုံး ၄,၀၀၀ လုံးအတွင်း ရေးပေးပါ။" }, 400);
          }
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
