// Minimal GitHub API client for the orchestrator.
//
// M1 is dry-run only, so this client deliberately has no branch, commit, or
// pull-request methods. It can read labelled issues and post a plan comment.
// Code-changing capabilities arrive in M2 behind the same policy checks.

import type { Env } from "./types";
import { isApprovalComment, parseLearnCommand, LEARN_MARKER } from "./policy";

export interface GitHubIssue {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  updated_at: string;
  user: { login: string };
  labels: Array<{ name: string } | string>;
  pull_request?: unknown;
}

interface GitHubComment {
  id: number;
  body: string | null;
  user?: { login: string };
}

export const GITHUB_FETCH_TIMEOUT_MS = 20_000;

async function githubFetch<T>(env: Env, path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "burma-agent-orchestrator",
  };
  if (init?.body) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    // Timeout (#686): a hung GitHub call previously killed the Worker
    // invocation silently after Reviewer PASS, stranding the task.
    response = await fetch(`https://api.github.com${path}`, {
      ...init, headers, signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error(`GitHub API timeout after ${GITHUB_FETCH_TIMEOUT_MS}ms for ${path}`, { cause: e });
    }
    throw e;
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API ${response.status} for ${path}: ${text.slice(0, 300)}`);
  }
  return (await response.json()) as T;
}

function repoPath(env: Env): string {
  return `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
}

/** Open issues carrying the agent-ready label, oldest first. Pull requests are filtered out. */
export async function listReadyIssues(env: Env): Promise<GitHubIssue[]> {
  const label = encodeURIComponent(env.AGENT_LABEL);
  const issues = await githubFetch<GitHubIssue[]>(
    env,
    `${repoPath(env)}/issues?state=open&labels=${label}&sort=created&direction=asc&per_page=20`,
  );
  return issues.filter((issue) => !issue.pull_request);
}

export async function issueHasCommentContaining(
  env: Env,
  issueNumber: number,
  marker: string,
): Promise<boolean> {
  const comments = await githubFetch<GitHubComment[]>(
    env,
    `${repoPath(env)}/issues/${issueNumber}/comments?per_page=100`,
  );
  return comments.some((comment) => comment.body?.includes(marker));
}

export async function createIssueComment(
  env: Env,
  issueNumber: number,
  body: string,
): Promise<void> {
  await githubFetch(env, `${repoPath(env)}/issues/${issueNumber}/comments`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

// ---- Phase 2: branch / commit / draft PR ----
function b64(s: string): string {
  const bytes = new TextEncoder().encode(s); let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
export async function getFileContent(env: Env, path: string): Promise<{ content: string; sha: string } | null> {
  try {
    const r = await githubFetch<{ content: string; sha: string }>(env, `${repoPath(env)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=main`);
    const bin = atob(r.content.replace(/\n/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return { content: new TextDecoder().decode(bytes), sha: r.sha };
  } catch (e) { if (String(e).includes(" 404 ")) return null; throw e; }
}
export async function ensureBranch(env: Env, branch: string): Promise<void> {
  try { await githubFetch(env, `${repoPath(env)}/git/ref/heads/${branch}`); return; }
  catch (e) { if (!String(e).includes(" 404 ")) throw e; }
  const main = await githubFetch<{ object: { sha: string } }>(env, `${repoPath(env)}/git/ref/heads/main`);
  await githubFetch(env, `${repoPath(env)}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: main.object.sha }) });
}
export async function putFileOnBranch(env: Env, branch: string, path: string, content: string, message: string): Promise<void> {
  let sha: string | undefined;
  try {
    const r = await githubFetch<{ sha: string }>(env, `${repoPath(env)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${branch}`);
    sha = r.sha;
  } catch (e) { if (!String(e).includes(" 404 ")) throw e; }
  await githubFetch(env, `${repoPath(env)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "PUT", body: JSON.stringify({ message, content: b64(content), branch, ...(sha ? { sha } : {}) }),
  });
}
export async function findOpenPr(env: Env, branch: string): Promise<{ number: number; html_url: string } | null> {
  const prs = await githubFetch<Array<{ number: number; html_url: string }>>(env, `${repoPath(env)}/pulls?state=open&head=${env.GITHUB_OWNER}:${branch}`);
  return prs[0] ?? null;
}
export async function createDraftPr(env: Env, branch: string, title: string, body: string): Promise<{ number: number; html_url: string }> {
  return githubFetch(env, `${repoPath(env)}/pulls`, { method: "POST", body: JSON.stringify({ title, body, head: branch, base: "main", draft: true }) });
}
export interface PrCheckSummary {
  total: number; completed: number; failed: number; pending: number;
  failedChecks: Array<{
    name: string; conclusion: string | null; detailsUrl: string | null;
    outputTitle: string | null; outputSummary: string | null; outputText: string | null;
    annotations: Array<{ path?: string; startLine?: number; title?: string; message?: string }>;
  }>;
}
export async function prCheckSummary(env: Env, prNumber: number): Promise<PrCheckSummary> {
  const pr = await githubFetch<{ head: { sha: string } }>(env, `${repoPath(env)}/pulls/${prNumber}`);
  interface CheckRun { id: number; name: string; status: string; conclusion: string | null; details_url?: string | null;
    output?: { title?: string | null; summary?: string | null; text?: string | null; annotations_count?: number } }
  const r = await githubFetch<{ check_runs: CheckRun[] }>(env, `${repoPath(env)}/commits/${pr.head.sha}/check-runs?per_page=100`);
  const runs = r.check_runs;
  const failedRuns = runs.filter((x) => x.status === "completed" && !["success", "neutral", "skipped"].includes(x.conclusion ?? ""));
  // Exact error detail for self-heal: annotations carry file:line + message.
  const failedChecks: PrCheckSummary["failedChecks"] = [];
  for (const run of failedRuns.slice(0, 4)) {
    let annotations: PrCheckSummary["failedChecks"][number]["annotations"] = [];
    try {
      const ann = await githubFetch<Array<{ path?: string; start_line?: number; title?: string; message?: string }>>(
        env, `${repoPath(env)}/check-runs/${run.id}/annotations?per_page=20`);
      annotations = ann.slice(0, 10).map((a) => ({ path: a.path, startLine: a.start_line, title: a.title, message: a.message }));
    } catch { /* annotations are best-effort; output excerpt still helps */ }
    failedChecks.push({
      name: run.name, conclusion: run.conclusion, detailsUrl: run.details_url ?? null,
      outputTitle: run.output?.title ?? null,
      outputSummary: run.output?.summary?.slice(0, 1500) ?? null,
      outputText: run.output?.text?.slice(0, 3000) ?? null,
      annotations,
    });
  }
  return { total: runs.length, completed: runs.filter((x) => x.status === "completed").length,
    failed: failedRuns.length,
    pending: runs.filter((x) => x.status !== "completed").length,
    failedChecks };
}

export async function issueHasTrustedApproval(env: Env, issueNumber: number, trustedCsv: string): Promise<boolean> {
  const comments = await githubFetch<GitHubComment[]>(env, `${repoPath(env)}/issues/${issueNumber}/comments?per_page=100`);
  // isApprovalComment excludes the Worker's own marker comments and
  // requires the command on its own line (issue #670 bypass fix).
  return comments.some((c) => isApprovalComment(c.body, c.user?.login, trustedCsv));
}

export async function listRepoFiles(env: Env): Promise<string[]> {
  const r = await githubFetch<{ tree: Array<{ path: string; type: string }> }>(env, `${repoPath(env)}/git/trees/main?recursive=1`);
  return r.tree.filter((x) => x.type === "blob" && /^(src|docs|e2e)\//.test(x.path)).map((x) => x.path).slice(0, 600);
}
export async function createIssue(env: Env, title: string, body: string, labels: string[]): Promise<GitHubIssue> {
  return githubFetch(env, `${repoPath(env)}/issues`, { method: "POST", body: JSON.stringify({ title, body, labels }) });
}
export async function updateIssue(env: Env, n: number, title: string, body: string): Promise<void> {
  await githubFetch(env, `${repoPath(env)}/issues/${n}`, { method: "PATCH", body: JSON.stringify({ title, body }) });
}

/** New trusted /agent learn lessons not yet confirmed by the Worker. */
export async function issueLearnCommands(env: Env, issueNumber: number, trustedCsv: string): Promise<Array<{commentId:number; lesson:string}>> {
  const comments = await githubFetch<GitHubComment[]>(env, `${repoPath(env)}/issues/${issueNumber}/comments?per_page=100`);
  const confirmed = new Set<number>();
  for (const c of comments) {
    if (c.body?.includes(LEARN_MARKER)) {
      const m = c.body.match(/learn-comment:(\d+)/); if (m) confirmed.add(Number(m[1]));
    }
  }
  const out: Array<{commentId:number; lesson:string}> = [];
  for (const c of comments) {
    if (confirmed.has(c.id)) continue;
    const lesson = parseLearnCommand(c.body, c.user?.login, trustedCsv);
    if (lesson) out.push({ commentId: c.id, lesson });
  }
  return out;
}
