import { discoverUnmetRoadmapItems } from "./roadmap-discovery.mjs";
import { buildRoadmapTaskProposals } from "./roadmap-task-proposals.mjs";
import { buildMaintenanceTaskProposals } from "./maintenance-task-proposals.mjs";

/**
 * Build the single trusted proposal snapshot shared by Chief generation and
 * checkpoint persistence. The timestamp is stored with the artifact so stale
 * task classification cannot drift between the two jobs.
 */
export function buildChiefProposalReviewInput({ queue, roadmapText, maintenanceEvidence = null, now = new Date().toISOString() } = {}) {
  if (!queue || !Array.isArray(queue.tasks)) throw new Error("Chief proposal review input requires a task queue.");
  const generatedAt = new Date(Date.parse(now));
  if (!Number.isFinite(generatedAt.getTime())) throw new Error("Chief proposal review timestamp must be valid.");
  const generatedAtIso = generatedAt.toISOString();
  const discovery = discoverUnmetRoadmapItems(roadmapText);
  const roadmapResult = buildRoadmapTaskProposals(discovery, queue, { limit: 10 });
  const maintenanceResult = buildMaintenanceTaskProposals({ queue, evidence: maintenanceEvidence, now: generatedAtIso, limit: 10 });
  return {
    generated_at: generatedAtIso,
    maintenance_evidence: maintenanceEvidence,
    proposals: [...roadmapResult.proposals, ...maintenanceResult.proposals].slice(0, 15),
    knownTaskIds: queue.tasks.map((task) => task.id),
    maintenance_summary: {
      counts: maintenanceResult.signal_counts,
      proposed: maintenanceResult.proposed_count,
      duplicates: maintenanceResult.duplicate_count,
      truncated: maintenanceResult.truncated,
    },
  };
}
