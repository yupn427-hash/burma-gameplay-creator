import { createHash } from "node:crypto";
import { isAllowedAgentPath } from "./agent-file-policy.mjs";

const CONTRACT_PATTERN = /<!--\s*AGENT_TASK_CONTRACT\s*([\s\S]*?)\s*-->/g;
const CONTRACT_KEYS = new Set([
  "schema_version",
  "issue_number",
  "issue_title",
  "goal",
  "files_to_change",
  "review_files",
  "acceptance_criteria",
  "risk",
  "architecture_rationale",
]);

function validatePathList(paths, trackedFiles, label, max) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > max) {
    throw new Error("Task contract " + label + " must contain 1-" + max + " paths.");
  }
  if (new Set(paths).size !== paths.length) {
    throw new Error("Task contract " + label + " contains duplicate paths.");
  }
  const tracked = new Set(trackedFiles);
  for (const path of paths) {
    if (!isAllowedAgentPath(path)) {
      throw new Error("Task contract " + label + " contains a protected or unsupported path: " + String(path));
    }
    if (!tracked.has(path)) {
      throw new Error("Task contract " + label + " references an untracked or missing path: " + path);
    }
  }
  return paths;
}

export function buildDeterministicPlan(issue, trackedFiles, repositoryOwner) {
  const body = String(issue?.body || "");
  const matches = [...body.matchAll(new RegExp(CONTRACT_PATTERN.source, "g"))];
  if (!matches.length) return null;
  if (matches.length !== 1) throw new Error("Issue must contain exactly one AGENT_TASK_CONTRACT block.");

  const owner = String(repositoryOwner || "").toLowerCase();
  if (!owner || String(issue?.user?.login || "").toLowerCase() !== owner ||
      issue?.state !== "open" || issue?.pull_request) {
    throw new Error("Deterministic task contracts require an open owner-created Issue.");
  }

  const raw = matches[0][1].trim();
  let contract;
  try {
    contract = JSON.parse(raw);
  } catch (error) {
    throw new Error("AGENT_TASK_CONTRACT must contain valid JSON: " + String(error?.message || error));
  }
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) {
    throw new Error("AGENT_TASK_CONTRACT must be a JSON object.");
  }
  const unknown = Object.keys(contract).filter((key) => !CONTRACT_KEYS.has(key));
  if (unknown.length) throw new Error("AGENT_TASK_CONTRACT contains unsupported keys: " + unknown.join(", "));
  if (contract.schema_version !== 1 ||
      Number(contract.issue_number) !== Number(issue.number) ||
      contract.issue_title !== issue.title) {
    throw new Error("AGENT_TASK_CONTRACT identity must exactly match the owner-created Issue.");
  }
  if (typeof contract.goal !== "string" || contract.goal.trim().length < 10 || contract.goal.trim().length > 500) {
    throw new Error("AGENT_TASK_CONTRACT goal must contain 10-500 characters.");
  }
  if (!Array.isArray(contract.acceptance_criteria) || contract.acceptance_criteria.length < 1 ||
      contract.acceptance_criteria.length > 20 ||
      contract.acceptance_criteria.some((item) => typeof item !== "string" || !item.trim() || item.trim().length > 300)) {
    throw new Error("AGENT_TASK_CONTRACT acceptance_criteria must contain 1-20 concise non-empty strings.");
  }
  if (!["low", "medium", "high"].includes(contract.risk)) {
    throw new Error("AGENT_TASK_CONTRACT risk must be low, medium or high.");
  }
  if (typeof contract.architecture_rationale !== "string" ||
      contract.architecture_rationale.trim().length < 20 ||
      contract.architecture_rationale.trim().length > 1000) {
    throw new Error("AGENT_TASK_CONTRACT architecture_rationale must contain 20-1000 characters.");
  }

  const filesToChange = validatePathList(contract.files_to_change, trackedFiles, "files_to_change", 5);
  const reviewFiles = validatePathList(contract.review_files, trackedFiles, "review_files", 12);
  if (filesToChange.some((path) => !reviewFiles.includes(path))) {
    throw new Error("Every files_to_change entry must also appear in review_files.");
  }

  return {
    continue: true,
    goal: contract.goal.trim(),
    files_to_change: filesToChange,
    review_files: reviewFiles,
    acceptance_criteria: contract.acceptance_criteria.map((item) => item.trim()),
    risk: contract.risk,
    architecture_rationale: contract.architecture_rationale.trim(),
    planning_mode: "owner-explicit-contract",
    task_issue_number: Number(issue.number),
    task_issue_title: issue.title,
    task_contract_sha256: createHash("sha256").update(raw).digest("hex"),
  };
}
