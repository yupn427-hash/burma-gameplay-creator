import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { validateTaskQueue } from "./task-queue.mjs";
import { buildChiefProposalReviewInput } from "./chief-proposal-review-input.mjs";
import { validateChiefProposalReview } from "./chief-proposal-review.mjs";

function candidateProposalTimestamp(raw) {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    return value?.proposal_generated_at;
  } catch {
    return null;
  }
}

export function createChiefIssueCommentArgs(issueNumber, comment, repository = process.env.GITHUB_REPOSITORY || "") {
  if (!/^[0-9]+$/.test(String(issueNumber))) throw new Error("A valid originating issue number is required.");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must be set to owner/repository for issue checkpoint persistence.");
  if (typeof comment !== "string" || !comment.trim()) throw new Error("A non-empty checkpoint comment is required.");
  return ["issue", "comment", String(issueNumber), "--repo", repository, "--body", comment];
}

export function createChiefProposalReviewCheckpoint(raw, { proposals, knownTaskIds, maintenanceEvidence = null, recordedAt = new Date().toISOString() } = {}) {
  let candidate;
  try { candidate = typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch { throw new Error("Chief proposal review artifact is not valid JSON."); }
  if (!candidate || candidate.schema_version !== 1) throw new Error("Chief proposal review artifact schema is invalid.");
  const validation = validateChiefProposalReview(candidate.proposal_decisions, proposals, knownTaskIds);
  if (!validation.valid) throw new Error("Chief proposal review failed trusted validation: " + validation.errors.join("; "));
  const payload = JSON.stringify({
    schema_version: 1,
    recorded_at: recordedAt,
    maintenance_evidence: maintenanceEvidence,
    decisions: validation.decisions,
    unreviewed_ids: validation.unreviewed_ids,
  });
  if (Buffer.byteLength(payload, "utf8") > 40000) throw new Error("Chief proposal review checkpoint exceeds the 40 KB limit.");
  const encoded = Buffer.from(payload, "utf8").toString("base64");
  const accepted = validation.decisions.filter((item) => item.action === "accept").length;
  const deferred = validation.decisions.filter((item) => item.action === "defer").length;
  const rejected = validation.decisions.filter((item) => item.action === "reject").length;
  return {
    encoded,
    comment: [
      "<!-- agent-chief-review-v1:" + encoded + " -->",
      "**Validated Chief roadmap proposal review**",
      "Accepted: " + accepted + " · Deferred: " + deferred + " · Rejected: " + rejected + " · Unreviewed: " + validation.unreviewed_ids.length,
      "Advisory checkpoint only. No queue records were created or changed.",
    ].join("\n"),
  };
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("A Chief proposal review artifact path is required.");
  const issueNumber = process.env.ISSUE_NUMBER || "";
  if (!/^[0-9]+$/.test(issueNumber)) {
    console.log("::notice::No originating task issue; Chief proposal review remains in the workflow artifact only.");
    return;
  }
  let raw;
  try { raw = await fs.readFile(file, "utf8"); }
  catch (error) {
    if (error?.code === "ENOENT") {
      console.log("::warning::No Chief proposal review artifact was downloaded; checkpoint persistence was skipped.");
      return;
    }
    throw error;
  }
  const queueText = process.env.AGENT_QUEUE_SNAPSHOT_PATH
    ? await fs.readFile(process.env.AGENT_QUEUE_SNAPSHOT_PATH, "utf8")
    : process.env.AGENT_QUEUE_SNAPSHOT?.trim()
      || await fs.readFile(".github/agents/tasks.json", "utf8");
  if (Buffer.byteLength(queueText, "utf8") > 5 * 1024 * 1024) {
    throw new Error("Queue snapshot exceeds the 5 MiB artifact context limit.");
  }
  const queue = JSON.parse(queueText);
  validateTaskQueue(queue);
  if (typeof candidateProposalTimestamp(raw) !== "string") throw new Error("Chief proposal review artifact is missing its proposal-generation timestamp.");
  const roadmap = await fs.readFile(".github/agents/ROADMAP.md", "utf8");
  const artifact = JSON.parse(raw);
  const evidenceText = process.env.AGENT_MAINTENANCE_EVIDENCE_PATH
    ? await fs.readFile(process.env.AGENT_MAINTENANCE_EVIDENCE_PATH, "utf8")
    : process.env.AGENT_MAINTENANCE_EVIDENCE?.trim() || "";
  if (Buffer.byteLength(evidenceText, "utf8") > 1024 * 1024) {
    throw new Error("Maintenance evidence exceeds the 1 MiB artifact context limit.");
  }
  let environmentEvidence = null;
  if (evidenceText) {
    environmentEvidence = JSON.parse(evidenceText);
    if (!environmentEvidence || environmentEvidence.schema_version !== 1) {
      throw new Error("Maintenance evidence snapshot schema is invalid.");
    }
  }
  const maintenanceEvidence = artifact.maintenance_evidence ?? environmentEvidence;
  const reviewInput = buildChiefProposalReviewInput({
    queue,
    roadmapText: roadmap,
    maintenanceEvidence,
    now: candidateProposalTimestamp(raw),
  });
  const checkpoint = createChiefProposalReviewCheckpoint(raw, {
    proposals: reviewInput.proposals,
    knownTaskIds: reviewInput.knownTaskIds,
    maintenanceEvidence,
  });
  execFileSync("gh", createChiefIssueCommentArgs(issueNumber, checkpoint.comment), { stdio: "inherit", env: process.env });
  console.log("Persisted validated Chief proposal review to issue #" + issueNumber + ".");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
