import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { collectMaintenanceEvidence } from "./maintenance-evidence.mjs";

function ghJson(args) {
  const output = execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });
  return JSON.parse(output);
}

function ghPaginatedArray(args, field) {
  const pages = ghJson(["api", "--paginate", "--slurp", ...args]);
  if (!Array.isArray(pages)) throw new Error("GitHub paginated API response was not an array.");
  return pages.flatMap((page) => {
    const value = field ? page?.[field] : page;
    if (!Array.isArray(value)) throw new Error("GitHub paginated API response did not contain an array.");
    return value;
  });
}

export async function collectMaintenanceEvidenceFromGitHub({
  repository,
  ghJsonImpl = ghJson,
  ghPaginatedArrayImpl = ghPaginatedArray,
  fetchImpl = globalThis.fetch,
  lockText,
  now = new Date().toISOString(),
} = {}) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("A valid GITHUB_REPOSITORY owner/name is required.");
  }
  if (typeof lockText !== "string" || !lockText.trim()) {
    throw new Error("The exact lockfile contents are required.");
  }

  let workflowRuns = [];
  let workflowHistoryAvailable = true;
  let workflowHistoryError = null;
  let workflowAttempts = [];
  let attemptHistoryAvailable = true;
  let attemptHistoryTruncated = false;
  let workflowHistoryTruncated = false;

  try {
    const cutoff = new Date(Date.parse(now) - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    workflowRuns = ghPaginatedArrayImpl([
      "repos/" + repository + "/actions/runs?per_page=100&created=%3E%3D" + cutoff,
    ], "workflow_runs");
    workflowHistoryTruncated = workflowRuns.length >= 1000;
  } catch (error) {
    workflowHistoryAvailable = false;
    workflowHistoryError = String(error?.message || error).slice(0, 240);
  }

  if (workflowHistoryAvailable) {
    const allCandidates = workflowRuns
      .filter((run) =>
        ["CI", "Browser E2E"].includes(run?.name) &&
        Number.isSafeInteger(run?.id) &&
        Number.isSafeInteger(run?.run_attempt) &&
        run.run_attempt > 1
      )
      .sort((a, b) => Date.parse(b.updated_at || b.created_at || "") - Date.parse(a.updated_at || a.created_at || ""))
    attemptHistoryTruncated = allCandidates.length > 10;
    const candidates = allCandidates.slice(0, 10);

    for (const run of candidates) {
      const attempts = [];
      for (let attemptNumber = 1; attemptNumber <= Math.min(run.run_attempt, 5); attemptNumber++) {
        try {
          const attempt = ghJsonImpl([
            "repos/" + repository + "/actions/runs/" + run.id + "/attempts/" + attemptNumber,
          ]);
          attempts.push({
            run_attempt: attempt.run_attempt,
            status: attempt.status,
            conclusion: attempt.conclusion,
          });
        } catch {
          attemptHistoryAvailable = false;
          break;
        }
      }
      workflowAttempts.push({
        run_id: run.id,
        run_number: run.run_number,
        name: run.name,
        head_sha: run.head_sha,
        head_branch: run.head_branch,
        event: run.event,
        html_url: run.html_url,
        attempts,
        complete: attempts.length === run.run_attempt && run.run_attempt <= 5,
      });
    }
  }

  return collectMaintenanceEvidence({
    workflowRuns,
    workflowAttempts,
    workflowHistoryAvailable,
    workflowHistoryError,
    attemptHistoryAvailable,
    attemptHistoryTruncated,
    workflowHistoryTruncated,
    lockText,
    fetchImpl,
    now,
  });
}

async function readRepoLockfile() {
  for (const candidate of ["package-lock.json", "bun.lock"]) {
    try {
      return await fs.readFile(candidate, "utf8");
    } catch {
      // Try next supported lockfile format.
    }
  }
  throw new Error("Neither package-lock.json nor bun.lock was found.");
}

async function main() {
  if (!process.env.GH_TOKEN) throw new Error("GH_TOKEN is required for read-only workflow history collection.");
  const repository = process.env.GITHUB_REPOSITORY || "";
  const lockText = await readRepoLockfile();
  const evidence = await collectMaintenanceEvidenceFromGitHub({ repository, lockText });
  const serialized = JSON.stringify(evidence);
  if (Buffer.byteLength(serialized, "utf8") > 1024 * 1024) {
    throw new Error("Maintenance evidence snapshot exceeds the 1 MiB artifact limit.");
  }
  process.stdout.write(serialized + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error("Maintenance evidence collection failed: " + String(error?.message || error));
    process.exitCode = 1;
  });
}
