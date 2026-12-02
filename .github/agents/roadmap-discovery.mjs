const OWNER_REVIEW_PATTERN = /branch protection|ruleset|permission|authentication|\bauth\b|secret|destructive|billing|production access|security control/i;

/** Parse unchecked roadmap checkboxes into advisory-only unmet criteria. */
export function discoverUnmetRoadmapItems(markdown, { limit = 100 } = {}) {
  if (typeof markdown !== "string") throw new Error("Roadmap content must be a string.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Roadmap discovery limit must be an integer from 1 to 200.");
  const items = [];
  let stage = "Uncategorized";
  let total = 0;
  let ownerReviewCount = 0;
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(Stage\s+\d+\s+[—-].+?)\s*$/i);
    if (heading) {
      stage = heading[1].trim();
      continue;
    }
    const checkbox = line.match(/^\s*-\s+\[\s\]\s+(.+?)\s*$/);
    if (!checkbox) continue;
    const title = checkbox[1].replace(/[*_]/g, "").replace(new RegExp(String.fromCharCode(96), "g"), "").trim();
    if (!title) continue;
    total++;
    const requiresOwnerReview = OWNER_REVIEW_PATTERN.test(title);
    if (requiresOwnerReview) ownerReviewCount++;
    if (items.length >= limit) continue;
    items.push({
      stage,
      title,
      risk: requiresOwnerReview ? "owner_review" : "routine",
      requires_owner_review: requiresOwnerReview,
    });
  }
  return {
    total,
    owner_review_count: ownerReviewCount,
    items,
    truncated: total > items.length,
  };
}
