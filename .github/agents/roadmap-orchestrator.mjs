import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ROADMAP_GOAL_TASK_ID = "self-driving-roadmap-phases-4-6";
const REQUIRED_DEPENDENCIES = ["add-task-risk-and-evidence-gates", "add-goal-planner-and-discovery"];

function stageChecklist(markdown, stageNumber) {
  if (typeof markdown !== "string" || !markdown.trim()) throw new Error("Roadmap content must be non-empty.");
  const heading = new RegExp("^## Stage " + stageNumber + "\\s+[—-].*$", "m").exec(markdown);
  if (!heading) throw new Error("Roadmap is missing Stage " + stageNumber + ".");
  const start = heading.index + heading[0].length;
  const next = markdown.slice(start).search(/^## Stage \d+\s+[—-]/m);
  const section = markdown.slice(start, next < 0 ? markdown.length : start + next);
  const items = [...section.matchAll(/^- \[([ xX])\] (.+)$/gm)].map((match) => ({
    complete: match[1].toLowerCase() === "x",
    title: match[2].trim()
  }));
  if (!items.length) throw new Error("Stage " + stageNumber + " has no checklist items.");
  return items;
}

function validateQueue(queue) {
  if (!queue || queue.schema_version !== 1 || !Array.isArray(queue.tasks)) throw new Error("Task queue schema is invalid.");
  const ids = new Set();
  for (const task of queue.tasks) {
    if (!task || typeof task.id !== "string" || !task.id || ids.has(task.id)) throw new Error("Task queue contains an invalid or duplicate task ID.");
    ids.add(task.id);
    if (!Array.isArray(task.dependencies) || !Array.isArray(task.acceptance_criteria)) throw new Error("Task " + task.id + " has invalid dependencies or acceptance criteria.");
  }
  for (const id of REQUIRED_DEPENDENCIES) {
    const prerequisite = queue.tasks.find((task) => task.id === id);
    if (!prerequisite || prerequisite.status !== "completed") throw new Error("Required prerequisite is not completed: " + id);
  }
}

export function ensureRoadmapGoal({ queue, roadmap, now = new Date().toISOString() } = {}) {
  let normalized = false;
  for (const task of queue?.tasks || []) {
    if (task && !Object.hasOwn(task, "retry_after")) {
      task.retry_after = null;
      normalized = true;
    }
  }
  validateQueue(queue);
  const date = new Date(now);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== now) throw new Error("now must be a valid ISO 8601 timestamp.");
  if (stageChecklist(roadmap, 4).every((item) => item.complete)) {
    if (normalized) queue.updated_at = now;
    return { changed: normalized, reason: "stage-4-complete", task_id: null };
  }
  const existing = queue.tasks.find((task) => task.id === ROADMAP_GOAL_TASK_ID);
  if (existing) {
    if (normalized) queue.updated_at = now;
    return { changed: normalized, reason: "goal-task-already-exists", task_id: existing.id, status: existing.status };
  }

  queue.tasks.push({
    id: ROADMAP_GOAL_TASK_ID,
    title: "Deliver remaining Stage 4–6 roadmap outcomes",
    description: [
      "Owner-authorized goal: continue the repository roadmap from Stage 4 through Stage 6.",
      "Start with unchecked Stage 4 Quality and Security criteria. Use the existing Research, Goal Planner, Chief, Developer, QA, Security and Debugger pipeline.",
      "The Goal Planner must split this goal into dependency-ordered tasks with explicit acceptance criteria and verifiable definition-of-done checks. Chief must review and approve each proposed task before queue insertion. Keep each implementation task within the existing five-file scope limit.",
      "Stage 5: implement safe QA, release-evidence and maintenance capabilities using existing mechanisms. Do not modify or invoke the production Cloudflare deployment workflow; deployment changes or production actions must be marked owner-review blocked.",
      "Stage 6: plan and deliver outcome-level product work only after prerequisites. Keep Subtitle Studio read-only and preserve existing authentication, privacy and user data.",
      "Do not modify database schemas, RLS, authentication, secrets, repository permissions, billing, production deployment configuration or production data. Do not modify .github/agents/gemini-broker.mjs or .github/agents/gemini-broker-runtime.mjs.",
      "Use feature branches and pull requests only. Never write directly to main. Require exact-head CI and review evidence before any merge; never self-approve or self-merge."
    ].join("\n\n"),
    status: "queued",
    priority: 110,
    dependencies: REQUIRED_DEPENDENCIES,
    attempt_count: 0,
    created_at: now,
    retry_after: null,
    checkpoint: "Created idempotently by the Self-Driving Roadmap Orchestrator from the owner's explicit Stage 4–6 instruction. Stage 4 is the first required milestone; no implementation has been claimed yet.",
    acceptance_criteria: [
      "Every remaining Stage 4 Quality and Security criterion is implemented with tests and exact-head CI evidence, or explicitly marked owner-review blocked with a concrete reason.",
      "Stage 5 QA, release-evidence and maintenance work is implemented without modifying or invoking the production deployment workflow.",
      "Stage 6 outcome-level work is decomposed into dependency-ordered tasks and only begins after its declared prerequisites pass.",
      "Every generated task has stable identity, explicit acceptance criteria, one to eight verifiable definition-of-done checks, and no more than five implementation files.",
      "All changes use feature branches and PRs; no direct main writes, self-approval or self-merge.",
      "Database, authentication, RLS, secrets, repository permissions, billing, production data, production deployment, Subtitle Studio implementation and Gemini Broker runtime remain untouched."
    ],
    goal_id: "self-driving-roadmap-phases-4-6",
    goal_title: "Complete the remaining roadmap from Stage 4 through Stage 6",
    goal_outcome: "Deliver verified quality/security, safe release/maintenance and outcome-level product capabilities while preserving owner-only high-risk controls.",
    risk: "medium",
    estimated_files: 5,
    definition_of_done: [
      "The Stage 4–6 goal is converted into validated, dependency-ordered tasks with explicit acceptance criteria and definition-of-done checks.",
      "Chief approval and existing owner-review gates are preserved for every generated task and sensitive change.",
      "The first implementation task addresses an unchecked Stage 4 criterion before any Stage 5 or Stage 6 work.",
      "All changes are isolated to feature branches and PRs and pass the exact required CI checks.",
      "No protected database, authentication, permissions, secrets, deployment, production data or Gemini Broker runtime files are changed."
    ]
  });
  queue.updated_at = now;
  return { changed: true, reason: "stage-4-goal-enqueued", task_id: ROADMAP_GOAL_TASK_ID, status: "queued" };
}

export async function ensureRoadmapGoalFile({ queuePath, roadmapPath, now } = {}) {
  if (typeof queuePath !== "string" || !queuePath.trim()) throw new Error("queuePath is required.");
  if (typeof roadmapPath !== "string" || !roadmapPath.trim()) throw new Error("roadmapPath is required.");
  const [queueText, roadmap] = await Promise.all([fs.readFile(queuePath, "utf8"), fs.readFile(roadmapPath, "utf8")]);
  let queue;
  try { queue = JSON.parse(queueText); } catch (error) { throw new Error("Task queue JSON is invalid: " + String(error?.message || error)); }
  const result = ensureRoadmapGoal({ queue, roadmap, now });
  if (result.changed) {
    const target = path.resolve(queuePath);
    const temporary = target + "." + process.pid + ".tmp";
    await fs.writeFile(temporary, JSON.stringify(queue, null, 2) + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
    await fs.rename(temporary, target);
  }
  return result;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = Object.fromEntries(args.map((argument) => {
    const index = argument.indexOf("=");
    if (index < 1) throw new Error("Arguments must use --name=value syntax.");
    return [argument.slice(2, index).replaceAll("-", "_"), argument.slice(index + 1)];
  }));
  if (command !== "ensure") throw new Error("Usage: node roadmap-orchestrator.mjs ensure --queue=PATH --roadmap=PATH");
  process.stdout.write(JSON.stringify(await ensureRoadmapGoalFile({ queuePath: options.queue, roadmapPath: options.roadmap })) + "\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => { console.error("Roadmap orchestration failed closed: " + String(error?.message || error)); process.exitCode = 1; });
}
