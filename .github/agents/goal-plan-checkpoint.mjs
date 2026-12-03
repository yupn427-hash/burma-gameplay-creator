import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { validateGoalPlan } from "./goal-plan-validator.mjs";

export function createIssueCommentArgs(issueNumber, comment, repository = process.env.GITHUB_REPOSITORY || "") {
  if (!/^[0-9]+$/.test(String(issueNumber))) throw new Error("A valid originating issue number is required.");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must be set to owner/repository for issue checkpoint persistence.");
  if (typeof comment !== "string" || !comment.trim()) throw new Error("A non-empty checkpoint comment is required.");
  return ["issue", "comment", String(issueNumber), "--repo", repository, "--body", comment];
}

export function createGoalPlanCheckpoint(raw) {
  let candidate;
  try { candidate = typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch { throw new Error("Goal-plan checkpoint is not valid JSON."); }
  const validation = validateGoalPlan(candidate);
  if (!validation.valid) throw new Error("Goal-plan checkpoint failed validation: " + validation.errors.join("; "));
  const payload = JSON.stringify({ goal: validation.plan.goal, tasks: validation.plan.tasks });
  if (Buffer.byteLength(payload, "utf8") > 40000) throw new Error("Goal-plan checkpoint exceeds the 40 KB limit.");
  const encoded = Buffer.from(payload, "utf8").toString("base64");
  return { encoded, comment: "<!-- agent-goal-plan-v1:" + encoded + " -->\n**Validated goal plan checkpoint**\nThis plan passed strict schema, dependency and completion-claim validation." };
}

async function main() {
  const file = process.argv[2];
  const issueNumber = process.env.ISSUE_NUMBER || "";
  if (!file) throw new Error("A goal-plan artifact path is required.");
  createIssueCommentArgs(issueNumber, "validation", process.env.GITHUB_REPOSITORY || "");
  let raw;
  try { raw = await fs.readFile(file, "utf8"); }
  catch (error) {
    if (error?.code === "ENOENT") {
      console.log("::warning::No validated goal-plan artifact was downloaded; checkpoint persistence was skipped.");
      return;
    }
    throw error;
  }
  const checkpoint = createGoalPlanCheckpoint(raw);
  execFileSync("gh", createIssueCommentArgs(issueNumber, checkpoint.comment), { stdio: "inherit", env: process.env });
  console.log("Persisted validated goal plan checkpoint to issue #" + issueNumber + ".");
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
