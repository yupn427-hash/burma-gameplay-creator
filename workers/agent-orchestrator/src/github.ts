// GitHub API client for the orchestrator: labelled issues, comments,
// branches, file writes, draft PRs and QA check summaries. Every call
// has a 20s timeout; list endpoints paginate. Policy checks in
// policy.ts decide what may be written; this client only transports.

import type { Env } from "./types.ts";
import { isApprovalComment, parseLearnCommand, LEARN_MARKER, latestCheckRuns, summarizeChecks } from "./policy.ts";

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
  created_at?: string;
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
  if (response.status === 204) return null as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

function repoPath(env: Env): string {
  return `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
}

/** Open issues carrying the agent-ready label, oldest first. Pull requests are filtered out. */
export async function listReadyIssues(env: Env): Promise<GitHubIssue[]> {
  const label = encodeURIComponent(env.AGENT_LABEL);
  const out: GitHubIssue[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await githubFetch<GitHubIssue[]>(
      env,
      `${repoPath(env)}/issues?state=open&labels=${label}&sort=created&direction=asc&per_page=100&page=${page}`,
    );
    out.push(...batch.filter((issue) => !issue.pull_request));
    if (batch.length < 100) break;
  }
  return out;
}

export async function listIssueComments(env: Env, issueNumber: number): Promise<GitHubComment[]> {
  const out: GitHubComment[] = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await githubFetch<GitHubComment[]>(
      env, `${repoPath(env)}/issues/${issueNumber}/comments?per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

export async function issueHasCommentContaining(
  env: Env,
  issueNumber: number,
  marker: string,
): Promise<boolean> {
  const comments = await listIssueComments(env, issueNumber);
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
export const MAX_READ_FILE_BYTES = 1_000_000;
export class FileTooLargeError extends Error {
  constructor(path: string, size: number) {
    super(`file too large to read safely: ${path} is ${size} bytes (max ${MAX_READ_FILE_BYTES})`);
  }
}
export async function getFileContent(env: Env, path: string, ref = "main"): Promise<{ content: string; sha: string } | null> {
  try {
    const r = await githubFetch<{ content: string; sha: string; size?: number }>(env, `${repoPath(env)}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
    // >1MB guard (audit P2): never pull huge blobs into prompts/memory.
    if ((r.size ?? 0) > MAX_READ_FILE_BYTES) throw new FileTooLargeError(path, r.size ?? 0);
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
export async function getMainHeadSha(env: Env): Promise<string> {
  const r = await githubFetch<{ object: { sha: string } }>(env, `${repoPath(env)}/git/ref/heads/main`);
  return r.object.sha;
}
export async function getBranchHeadSha(env: Env, branch: string): Promise<string | null> {
  try {
    const r = await githubFetch<{ object: { sha: string } }>(env, `${repoPath(env)}/git/ref/heads/${branch}`);
    return r.object.sha;
  } catch (e) { if (String(e).includes(" 404 ")) return null; throw e; }
}
/** How far a branch is behind main. A stale agent branch with no open
 * PR is reset to current main before writing, so reviewed files never
 * land on an old base and revert newer main (audit P0-5). */
export async function branchBehindBy(env: Env, branch: string): Promise<number> {
  const r = await githubFetch<{ behind_by?: number }>(env, `${repoPath(env)}/compare/main...${branch}`);
  return r.behind_by ?? 0;
}
export async function deleteBranch(env: Env, branch: string): Promise<void> {
  await githubFetch(env, `${repoPath(env)}/git/refs/heads/${branch}`, { method: "DELETE" });
}
export async function putFileOnBranch(env: Env, branch: string, path: string, content: string, message: string): Promise<void> {
  if (new TextEncoder().encode(content).length > MAX_READ_FILE_BYTES)
    throw new FileTooLargeError(path, new TextEncoder().encode(content).length);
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
  const allRuns: CheckRun[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await githubFetch<{ total_count: number; check_runs: CheckRun[] }>(
      env, `${repoPath(env)}/commits/${pr.head.sha}/check-runs?per_page=100&page=${page}`);
    allRuns.push(...r.check_runs);
    if (allRuns.length >= r.total_count || r.check_runs.length < 100) break;
  }
  // Commit statuses (legacy contexts) are not in check-runs (P1-9).
  let statuses: Array<{ context: string; state: string; description?: string | null; target_url?: string | null }> = [];
  try {
    const combined = await githubFetch<{ statuses?: typeof statuses }>(
      env, `${repoPath(env)}/commits/${pr.head.sha}/status`);
    statuses = combined.statuses ?? [];
  } catch { /* statuses are additive; check-runs still decide */ }
  const summary = summarizeChecks(allRuns, statuses);
  const latest = latestCheckRuns(allRuns);
  const failedRuns = latest.filter((x) => x.status === "completed" && !["success", "neutral", "skipped"].includes(x.conclusion ?? ""));
  // Exact error detail for self-heal: annotations carry file:line + message.
  const failedChecks: PrCheckSummary["failedChecks"] = [];
  for (const run of failedRuns.slice(0, 4)) {
    let annotations: PrCheckSummary["failedChecks"][number]["annotations"] = [];
    try {
      const ann = await githubFetch<Array<{ path?: string; start_line?: number; title?: string; message?: string }>>(
        env, `${repoPath(env)}/check-runs/${run.id}/annotations?per_page=100`);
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
  const checkNames = new Set(latest.map((r) => r.name));
  for (const st of statuses) {
    if (checkNames.has(st.context)) continue;
    if (st.state === "failure" || st.state === "error") {
      failedChecks.push({ name: st.context, conclusion: st.state, detailsUrl: st.target_url ?? null,
        outputTitle: null, outputSummary: st.description?.slice(0, 1500) ?? null, outputText: null, annotations: [] });
    }
  }
  return { total: summary.total, completed: summary.completed,
    failed: summary.failed, pending: summary.pending, failedChecks };
}

export async function issueHasTrustedApproval(env: Env, issueNumber: number, trustedCsv: string): Promise<boolean> {
  return (await issueApprovalInfo(env, issueNumber, trustedCsv)).approvalAt !== null;
}

/** Latest trusted approval time. Approval is bound to issue content:
 * it must postdate the last body edit (audit P0-4). */
export async function issueApprovalInfo(env: Env, issueNumber: number, trustedCsv: string): Promise<{ approvalAt: string | null }> {
  const comments = await listIssueComments(env, issueNumber);
  let approvalAt: string | null = null;
  for (const c of comments) {
    // isApprovalComment excludes the Worker's own marker comments and
    // requires the command on its own line (issue #670 bypass fix).
    if (isApprovalComment(c.body, c.user?.login, trustedCsv) && c.created_at) {
      if (!approvalAt || c.created_at > approvalAt) approvalAt = c.created_at;
    }
  }
  return { approvalAt };
}

/** Last issue-body edit time via GraphQL userContentEdits (REST
 * updated_at also moves on comments/labels, so it cannot bind an
 * approval to content). Best-effort: null when unavailable, in which
 * case the stored content hash is the binding. */
export async function issueLastEditedAt(env: Env, issueNumber: number): Promise<string | null> {
  try {
    const r = await githubFetch<{ data?: { repository?: { issue?: { userContentEdits?: { nodes?: Array<{ editedAt?: string }> } } } } }>(
      env, `/graphql`, { method: "POST", body: JSON.stringify({
        query: "query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){userContentEdits(last:1){nodes{editedAt}}}}}",
        variables: { o: env.GITHUB_OWNER, r: env.GITHUB_REPO, n: issueNumber },
      }) });
    return r.data?.repository?.issue?.userContentEdits?.nodes?.[0]?.editedAt ?? null;
  } catch { return null; }
}

/** Intake file list cap (item 8): was 600, silently hiding files as the
 * repo grows. Ranking in policy.ts keeps the prompt short regardless. */
export const MAX_REPO_FILES = 2000;
export async function listRepoFiles(env: Env): Promise<string[]> {
  const r = await githubFetch<{ tree: Array<{ path: string; type: string }>; truncated?: boolean }>(
    env, `${repoPath(env)}/git/trees/main?recursive=1`);
  let paths = r.tree.filter((x) => x.type === "blob" && /^(src|docs|e2e)\//.test(x.path)).map((x) => x.path);
  if (r.truncated) {
    // Truncated tree (audit P1-10): fetch each allowed subtree directly
    // so intake never chooses from a silently incomplete file list.
    const merged = new Set(paths);
    for (const dir of ["src", "docs", "e2e"]) {
      try {
        const sub = await githubFetch<{ tree: Array<{ path: string; type: string }> }>(
          env, `${repoPath(env)}/git/trees/main:${dir}?recursive=1`);
        for (const x of sub.tree) if (x.type === "blob") merged.add(`${dir}/${x.path}`);
      } catch { /* keep what the root tree gave us */ }
    }
    paths = [...merged];
  }
  return paths.sort().slice(0, MAX_REPO_FILES);
}
export async function createIssue(env: Env, title: string, body: string, labels: string[]): Promise<GitHubIssue> {
  return githubFetch(env, `${repoPath(env)}/issues`, { method: "POST", body: JSON.stringify({ title, body, labels }) });
}
export async function updateIssue(env: Env, n: number, title: string, body: string): Promise<void> {
  await githubFetch(env, `${repoPath(env)}/issues/${n}`, { method: "PATCH", body: JSON.stringify({ title, body }) });
}

/** New trusted /agent learn lessons not yet confirmed by the Worker. */
export async function issueLearnCommands(env: Env, issueNumber: number, trustedCsv: string): Promise<Array<{commentId:number; lesson:string}>> {
  const comments = await listIssueComments(env, issueNumber);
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
