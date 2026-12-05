import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";
import { buildMaintenanceTaskProposals } from "./maintenance-task-proposals.mjs";
import { validateChiefProposalReview } from "./chief-proposal-review.mjs";
import { validateTaskQueue } from "./task-queue.mjs";

const CHECKPOINT_PATTERN = /<!-- agent-chief-review-v1:([A-Za-z0-9+/=]+) -->/;
const MAX_REVIEW_BYTES = 40000;
const MAX_QUEUE_TASKS = 100;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function normalize(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function skipped(queue, reason) {
  return { queue, addedTaskIds: [], skipped: reason };
}

/**
 * Import only bot-authored, trusted-checkpoint decisions that still match the
 * current trusted roadmap. The result is idempotent and validates the full
 * queue before returning any mutation.
 */
export function reconcileChiefProposalReview(queue, comments, {
  roadmapMarkdown,
  maintenanceEvidence,
  issueNumber = "",
  now = Date.now(),
} = {}) {
  validateTaskQueue(queue);
  if (!Array.isArray(comments)) return skipped(queue, "Issue comments are unavailable.");
  if (typeof roadmapMarkdown !== "string" || !roadmapMarkdown.trim()) {
    return skipped(queue, "Trusted roadmap content is unavailable.");
  }

  const comment = [...comments].reverse().find((item) =>
    item?.user?.login === "github-actions[bot]"
    && item?.user?.type === "Bot"
    && typeof item.body === "string"
    && CHECKPOINT_PATTERN.test(item.body)
  );
  if (!comment) return skipped(queue, "No bot-authored Chief review checkpoint exists.");

  const encoded = comment.body.match(CHECKPOINT_PATTERN)?.[1] || "";
  if (!encoded || encoded.length > Math.ceil(MAX_REVIEW_BYTES / 3) * 4 + 8) {
    return skipped(queue, "Chief review checkpoint exceeds the size limit.");
  }
  let payload;
  try {
    const decoded = Buffer.from(encoded, "base64");
    if (decoded.toString("base64") !== encoded || decoded.byteLength > MAX_REVIEW_BYTES) {
      return skipped(queue, "Chief review checkpoint encoding or size is invalid.");
    }
    payload = JSON.parse(decoded.toString("utf8"));
  } catch {
    return skipped(queue, "Chief review checkpoint is not valid base64 JSON.");
  }
  if (!isRecord(payload) || payload.schema_version !== 1
    || typeof payload.recorded_at !== "string" || !Number.isFinite(Date.parse(payload.recorded_at))
    || !Array.isArray(payload.decisions) || payload.decisions.length > 10) {
    return skipped(queue, "Chief review checkpoint schema is invalid.");
  }

  if (payload.decisions.some((decision) => !isRecord(decision) || !["accept", "defer", "reject"].includes(decision.action))) {
    return skipped(queue, "Chief review contains a malformed decision.");
  }
  const accepted = payload.decisions.filter((decision) => decision.action === "accept");
  if (!accepted.length) return skipped(queue, "Chief review contains no accepted proposals.");

  const discovery = discoverUnmetRoadmapItems(roadmapMarkdown);
  const roadmapResult = buildRoadmapTaskProposals(discovery, queue, { limit: 10 });
  const evidenceForRevalidation = maintenanceEvidence === undefined
    ? payload.maintenance_evidence ?? null
    : maintenanceEvidence;
  const maintenanceResult = buildMaintenanceTaskProposals({
    queue,
    evidence: evidenceForRevalidation,
    now: new Date(now).toISOString(),
    limit: 10,
  });
  const allProposals = [...roadmapResult.proposals, ...maintenanceResult.proposals].slice(0, 15);
  const proposalById = new Map(allProposals.map((proposal) => [proposal.id, proposal]));
  const taskById = new Map(queue.tasks.map((task) => [task.id, task]));
  const titleKeys = new Set(queue.tasks.map((task) => normalize(task.roadmap_title || task.title)).filter(Boolean));
  const pending = [];

  for (const decision of accepted) {
    if (typeof decision.id !== "string" || !decision.id.trim()) {
      return skipped(queue, "Chief review contains an accepted decision without a stable ID.");
    }
    const existing = taskById.get(decision.id);
    if (existing) {
      if (existing.source_proposal_id !== decision.id) {
        return skipped(queue, "Accepted proposal ID conflicts with an existing task: " + decision.id);
      }
      continue;
    }
    const proposal = proposalById.get(decision.id);
    if (!proposal) {
      const titleKey = normalize(decision.proposal_title);
      if (decision.proposal_stage !== "Uncategorized" && titleKey && titleKeys.has(titleKey)) continue;
      return skipped(queue, "Accepted proposal is stale or absent from the trusted roadmap: " + decision.id);
    }
    pending.push(decision);
  }

  if (!pending.length) return skipped(queue, "All accepted proposals were already imported or deduplicated.");
  if (queue.tasks.length + pending.length > MAX_QUEUE_TASKS) {
    return skipped(queue, "Import would exceed the bounded task queue size.");
  }

  const validation = validateChiefProposalReview(
    pending,
    allProposals,
    queue.tasks.map((task) => task.id),
  );
  if (!validation.valid) {
    return skipped(queue, "Chief decisions failed current trusted validation: " + validation.errors.join("; "));
  }

  const nextQueue = { ...queue, tasks: [...queue.tasks] };
  const createdAt = payload.recorded_at;
  const updatedAt = new Date(now).toISOString();
  for (const decision of validation.decisions) {
    const proposal = proposalById.get(decision.id);
    if (!proposal || proposal.risk === "owner_review" || proposal.requires_owner_review === true) {
      return skipped(queue, "Owner-review or missing proposal cannot enter the executable queue.");
    }
    if (proposal.source_task_id && decision.dependencies.includes(proposal.source_task_id)) {
      return skipped(queue, "Maintenance diagnosis must not wait for its blocked or failing source task: " + proposal.source_task_id);
    }
    const isMaintenance = typeof proposal.signal_type === "string" &&
      (typeof proposal.source_task_id === "string" || typeof proposal.source_evidence_id === "string");
    nextQueue.tasks.push({
      id: decision.id,
      title: proposal.title,
      ...(proposal.stage ? { roadmap_title: proposal.title, roadmap_stage: proposal.stage } : {}),
      description: decision.description,
      status: "queued",
      priority: decision.priority,
      dependencies: decision.dependencies,
      attempt_count: 0,
      created_at: createdAt,
      updated_at: updatedAt,
      retry_after: null,
      checkpoint: "Chief approved this routine roadmap proposal; queued for bounded execution.",
      acceptance_criteria: decision.acceptance_criteria,
      definition_of_done: decision.definition_of_done,
      risk: "routine",
      estimated_files: decision.estimated_files,
      source_proposal_id: decision.id,
      source_proposal_kind: isMaintenance ? "maintenance" : "roadmap",
      ...(isMaintenance ? {
        ...(proposal.source_task_id ? { source_task_id: proposal.source_task_id } : {}),
        ...(proposal.source_evidence_id ? { source_evidence_id: proposal.source_evidence_id } : {}),
        signal_type: proposal.signal_type,
        maintenance_signal_key: proposal.maintenance_signal_key,
      } : {}),
      source_review_issue: String(issueNumber || ""),
      source_review_comment_id: String(comment.id || ""),
      source_review_recorded_at: createdAt,
    });
  }
  nextQueue.updated_at = updatedAt;
  try {
    validateTaskQueue(nextQueue);
  } catch (error) {
    return skipped(queue, "Imported task set failed queue validation: " + error.message);
  }
  return {
    queue: nextQueue,
    addedTaskIds: validation.decisions.map((decision) => decision.id),
    skipped: null,
  };
}
