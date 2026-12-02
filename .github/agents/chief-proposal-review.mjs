const COMPLETION_KEYS = ["status", "completed", "completionEvidence", "completion_evidence"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value, max = 2000) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/** Validate Chief decisions over advisory roadmap proposals without mutating the queue. */
export function validateChiefProposalReview(decisions, proposals, knownTaskIds = []) {
  if (!Array.isArray(proposals)) return { valid: false, errors: ["Proposals must be an array."] };
  if (!Array.isArray(knownTaskIds) || knownTaskIds.some((id) => typeof id !== "string")) {
    return { valid: false, errors: ["Known task IDs must be an array of strings."] };
  }
  const byId = new Map(proposals.filter((item) => isRecord(item) && typeof item.id === "string").map((item) => [item.id, item]));
  if (byId.size !== proposals.length) return { valid: false, errors: ["Proposal IDs must be unique non-empty strings."] };
  if (decisions === undefined || decisions === null) {
    return { valid: true, decisions: [], unreviewed_ids: [...byId.keys()], errors: [] };
  }
  if (!Array.isArray(decisions)) return { valid: false, errors: ["Chief proposal decisions must be an array."] };

  const errors = [];
  const seen = new Set();
  const normalized = [];
  const accepted = new Map();
  const known = new Set(knownTaskIds);

  for (const [index, decision] of decisions.entries()) {
    const label = "Chief decision at index " + index;
    if (!isRecord(decision)) {
      errors.push(label + " must be an object.");
      continue;
    }
    if (COMPLETION_KEYS.some((key) => Object.prototype.hasOwnProperty.call(decision, key))) {
      errors.push(label + " contains a prohibited completion/status claim.");
    }
    const id = typeof decision.id === "string" ? decision.id.trim() : "";
    if (!byId.has(id)) {
      errors.push(label + " references an unknown proposal ID.");
      continue;
    }
    if (seen.has(id)) errors.push("Duplicate Chief decision for proposal " + id + ".");
    seen.add(id);
    const proposal = byId.get(id);
    const action = decision.action;
    if (!["accept", "defer", "reject"].includes(action)) errors.push(label + " action must be accept, defer or reject.");
    if (!nonEmptyString(decision.reason, 500)) errors.push(label + " requires a concise reason (maximum 500 characters).");
    if (proposal.requires_owner_review === true || proposal.risk === "owner_review") {
      if (action === "accept") errors.push("Owner-review proposal cannot be accepted automatically: " + id + ".");
    }
    if (action !== "accept") {
      normalized.push({ id, proposal_title: String(proposal.title || ""), proposal_stage: String(proposal.stage || "Uncategorized"), proposal_risk: proposal.risk || (proposal.requires_owner_review ? "owner_review" : "routine"), action, reason: String(decision.reason || "").trim() });
      continue;
    }

    if (!nonEmptyString(decision.description, 3000)) errors.push(label + " accepted task requires a bounded description.");
    if (!Array.isArray(decision.acceptance_criteria) || decision.acceptance_criteria.length === 0
      || decision.acceptance_criteria.length > 8 || decision.acceptance_criteria.some((item) => !nonEmptyString(item, 500))) {
      errors.push(label + " accepted task requires 1-8 concise acceptance criteria.");
    }
    if (!Number.isFinite(decision.priority) || decision.priority < 1 || decision.priority > 100) {
      errors.push(label + " accepted task priority must be a number from 1 to 100.");
    }
    if (!Number.isInteger(decision.estimated_files) || decision.estimated_files < 1 || decision.estimated_files > 5) {
      errors.push(label + " accepted task must fit within the five-file per-run limit.");
    }
    if (!Array.isArray(decision.definition_of_done) || decision.definition_of_done.length === 0
      || decision.definition_of_done.length > 8 || decision.definition_of_done.some((item) => !nonEmptyString(item, 500))) {
      errors.push(label + " accepted task requires 1-8 explicit definition_of_done checks.");
    }
    if (!Array.isArray(decision.dependencies) || decision.dependencies.some((dep) => typeof dep !== "string" || !dep.trim())) {
      errors.push(label + " dependencies must be an array of task/proposal IDs.");
    }
    const dependencies = Array.isArray(decision.dependencies) ? decision.dependencies.map((dep) => dep.trim()) : [];
    if (new Set(dependencies).size !== dependencies.length) errors.push(label + " contains duplicate dependencies.");
    for (const dependency of dependencies) {
      if (dependency === id) errors.push(label + " cannot depend on itself.");
      else if (!known.has(dependency) && !byId.has(dependency)) errors.push(label + " references an unknown dependency: " + dependency + ".");
    }
    const item = {
      id,
      proposal_title: String(proposal.title || ""),
      proposal_stage: String(proposal.stage || "Uncategorized"),
      proposal_risk: proposal.risk || (proposal.requires_owner_review ? "owner_review" : "routine"),
      action,
      reason: String(decision.reason || "").trim(),
      description: String(decision.description || "").trim(),
      acceptance_criteria: Array.isArray(decision.acceptance_criteria) ? decision.acceptance_criteria.map((value) => String(value).trim()) : [],
      definition_of_done: Array.isArray(decision.definition_of_done) ? decision.definition_of_done.map((value) => String(value).trim()) : [],
      priority: decision.priority,
      dependencies,
      estimated_files: decision.estimated_files,
      risk: proposal.risk || (proposal.requires_owner_review ? "owner_review" : "routine"),
    };
    accepted.set(id, item);
    normalized.push(item);
  }

  for (const [id, item] of accepted) {
    for (const dependency of item.dependencies) {
      if (byId.has(dependency) && !accepted.has(dependency)) {
        errors.push("Accepted proposal " + id + " depends on a proposal that Chief did not accept: " + dependency + ".");
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dependency of accepted.get(id)?.dependencies || []) {
      if (accepted.has(dependency) && !visit(dependency)) return false;
    }
    visiting.delete(id);
    visited.add(id);
    return true;
  }
  for (const id of accepted.keys()) {
    if (!visit(id)) {
      errors.push("Cycle detected in Chief-approved proposal dependencies.");
      break;
    }
  }

  if (errors.length) return { valid: false, errors };
  return {
    valid: true,
    decisions: normalized,
    unreviewed_ids: [...byId.keys()].filter((id) => !seen.has(id)),
    errors: [],
  };
}
