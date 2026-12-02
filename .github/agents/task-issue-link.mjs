import fs from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * Find the task issue by its exact queue-task-id marker. A fuzzy search on the
 * task id alone can link a task to a different task's issue.
 */
export function findTaskIssueUrl(issues, taskId) {
  if (!taskId) return "";
  const marker = "<!-- queue-task-id: " + taskId + " -->";
  const match = (Array.isArray(issues) ? issues : []).find((issue) =>
    issue?.user?.login === "github-actions[bot]" &&
    issue?.user?.type === "Bot" &&
    !issue.pull_request &&
    typeof issue.body === "string" &&
    issue.body.includes(marker) &&
    typeof issue.html_url === "string" &&
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/.test(issue.html_url)
  );
  return match?.html_url || "";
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
