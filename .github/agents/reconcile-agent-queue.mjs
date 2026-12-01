import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const QUEUE_PATH = path.join(ROOT, ".github/agents/tasks.json");

export async function reconcileQueue(queue, { getIssueComments, getPullRequest, now = Date.now() }) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Invalid queue schema.");
  let changed = 0;
  for (const task of queue.tasks) {
    if (!["in_progress", "awaiting_validation"].includes(task.status) || !task.issue_url) continue;
    const issueMatch = task.issue_url.match(/\/issues\/(\d+)(?:$|[?#])/);
    if (!issueMatch) continue;
    const comments = await getIssueComments(Number(issueMatch[1]));
    const prComment = [...comments].reverse().find((comment) =>
      typeof comment.body === "string" && /validated pull request:/i.test(comment.body)
    );
    if (!prComment) continue;
    const prMatch = prComment.body.match(/https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)/i);
    if (!prMatch) continue;
    const prUrl = prMatch[0];
    const pr = await getPullRequest(Number(prMatch[1]));
    const updatedAt = new Date(now).toISOString();
    if (pr.merged === true && pr.merge_commit_sha && pr.base?.ref === "main") {
      task.status = "completed";
      task.pr_url = prUrl;
      task.commit_sha = pr.merge_commit_sha;
      task.evidence = "Merged " + prUrl + " at " + pr.merge_commit_sha;
      task.completed_at = updatedAt;
      task.retry_after = null;
      task.checkpoint = "Pull request merged into main; completion evidence recorded.";
    } else if (pr.state === "open" && pr.base?.ref === "main") {
      task.status = "awaiting_validation";
      task.pr_url = prUrl;
      task.commit_sha = pr.head?.sha || null;
      task.checkpoint = "Pull request is open; waiting for required checks and merge.";
    } else if (pr.state === "closed" && pr.merged !== true) {
      const delayHours = Math.min(24 * 7, 2 ** Math.max(1, task.attempt_count ?? 1));
      task.status = "retry_wait";
      task.retry_after = new Date(now + delayHours * 3600_000).toISOString();
      task.last_error = "Agent pull request was closed without merging: " + prUrl;
      task.checkpoint = "Retry is scheduled after bounded backoff; existing task issue will be reused.";
    } else {
      task.status = "blocked";
      task.blocked_reason = "PR evidence failed the main-branch merge policy: " + prUrl;
      task.checkpoint = "Manual review required; queue will not claim this task automatically.";
    }
    task.updated_at = updatedAt;
    changed++;
  }
  if (changed) queue.updated_at = new Date(now).toISOString();
  return { queue, changed };
}

function ghJson(args) {
  const output = execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return JSON.parse(output);
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !process.env.GH_TOKEN) throw new Error("GITHUB_REPOSITORY and GH_TOKEN are required.");
  const queue = JSON.parse(await fs.readFile(QUEUE_PATH, "utf8"));
  const result = await reconcileQueue(queue, {
    getIssueComments: (number) => ghJson(["api", "repos/" + repo + "/issues/" + number + "/comments?per_page=100"]),
    getPullRequest: (number) => ghJson(["api", "repos/" + repo + "/pulls/" + number]),
  });
  if (result.changed) {
    const temp = QUEUE_PATH + "." + process.pid + ".tmp";
    await fs.writeFile(temp, JSON.stringify(result.queue, null, 2) + "\n", { mode: 0o600 });
    await fs.rename(temp, QUEUE_PATH);
  }
  console.log(JSON.stringify({ reconciled: result.changed }));
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
