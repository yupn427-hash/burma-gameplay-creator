function normalize(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function slug(value) {
  return normalize(value).replace(/\s+/g, "-");
}

function hash(value) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

function stableProposalId(stage, title) {
  const source = normalize(stage) + "|" + normalize(title);
  const prefix = "roadmap-" + slug(stage) + "-" + slug(title);
  return prefix.slice(0, 55).replace(/-+$/g, "") + "-" + hash(source);
}

function stagePriority(stage) {
  const match = String(stage).match(/Stage\s+(\d+)/i);
  const number = match ? Number(match[1]) : 6;
  return [95, 90, 85, 75, 65, 60, 50][number] ?? 40;
}

/** Create deduplicated, advisory task proposals without mutating the queue. */
export function buildRoadmapTaskProposals(discovery, queue, { limit = 50 } = {}) {
  if (!discovery || !Array.isArray(discovery.items)) throw new Error("Roadmap discovery result is invalid.");
  if (!queue || !Array.isArray(queue.tasks)) throw new Error("Task queue is invalid.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Proposal limit must be an integer from 1 to 100.");
  const existingIds = new Set(queue.tasks.map((task) => task?.id).filter((id) => typeof id === "string"));
  const existingTitles = new Map();
  for (const task of queue.tasks) {
    const key = normalize(task?.roadmap_title || task?.title);
    if (key && !existingTitles.has(key)) existingTitles.set(key, task.id);
  }

  const proposals = [];
  const duplicates = [];
  const seenTitles = new Set(existingTitles.keys());
  for (const item of discovery.items) {
    if (!item || typeof item.title !== "string" || !item.title.trim()) continue;
    const titleKey = normalize(item.title);
    const existingId = existingTitles.get(titleKey);
    const id = stableProposalId(item.stage, item.title);
    if (seenTitles.has(titleKey) || existingIds.has(id)) {
      duplicates.push({ title: item.title, existing_task_id: existingId || id });
      continue;
    }
    if (proposals.length >= limit) continue;
    const requiresOwnerReview = item.requires_owner_review === true || item.risk === "owner_review";
    seenTitles.add(titleKey);
    proposals.push({
      id,
      title: item.title.trim(),
      description: "Roadmap item from " + String(item.stage || "Uncategorized") + ". Chief must refine scope, dependencies and acceptance criteria before queue insertion.",
      stage: String(item.stage || "Uncategorized"),
      priority: stagePriority(item.stage),
      risk: requiresOwnerReview ? "owner_review" : "routine",
      requires_owner_review: requiresOwnerReview,
      status: "proposed",
      acceptance_criteria: [item.title.trim()],
      dependencies: [],
      requires_chief_planning: true,
      auto_queue_eligible: false,
      blocked_reason: requiresOwnerReview ? "Owner review is required before this proposal can enter the executable queue." : null,
    });
  }
  return {
    total_candidates: Number.isInteger(discovery.total) ? discovery.total : discovery.items.length,
    proposed_count: proposals.length,
    duplicate_count: duplicates.length,
    truncated: discovery.truncated === true || discovery.items.length > proposals.length + duplicates.length,
    proposals,
    duplicates,
  };
}
