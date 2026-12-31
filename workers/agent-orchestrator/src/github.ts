// Minimal GitHub API client for the orchestrator.
//
// M1 is dry-run only, so this client deliberately has no branch, commit, or
// pull-request methods. It can read labelled issues and post a plan comment.
// Code-changing capabilities arrive in M2 behind the same policy checks.

import type { Env } from "./types";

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
  body: string | null;
}

async function githubFetch<T>(env: Env, path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "burma-agent-orchestrator",
  };
  if (init?.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`https://api.github.com${path}`, { ...init, headers });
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
