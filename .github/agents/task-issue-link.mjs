import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const TRUSTED_TASK_ISSUE_LOGIN = "github-actions[bot]";

/**
 * Reuse only a regular issue created by the trusted GitHub Actions bot and
 * carrying the exact queue-task-id marker. Never attach work to a user issue
 * or a pull request that happens to contain a copied marker.
 */
export function findTaskIssueUrl(issues, taskId) {
  if (!taskId) return "";
  const marker = "<!-- queue-task-id: " + taskId + " -->";
  const match = (Array.isArray(issues) ? issues : []).find((issue) =>
    issue?.user?.login === TRUSTED_TASK_ISSUE_LOGIN &&
    issue?.user?.type === "Bot" &&
    !issue?.pull_request &&
    typeof issue.body === "string" &&
    issue.body.includes(marker) &&
    typeof issue.url === "string" &&
    /^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/issues\/\d+$/.test(issue.url)
  );
  return match?.html_url || (match?.url ? match.url.replace("https://api.github.com/repos/", "https://github.com/").replace("/issues/", "/issues/") : "");
}

function main() {
  const taskId = process.argv[2];
  if (!taskId) throw new Error("Task id is required.");
  const issues = JSON.parse(fs.readFileSync(0, "utf8") || "[]");
  const url = findTaskIssueUrl(issues, taskId);
  if (url) process.stdout.write(url + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
