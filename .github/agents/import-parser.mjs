import { validateGoalPlan } from "./goal-plan-validator.mjs";

export const TRUSTED_AGENT_LOGIN = "github-actions[bot]";

const MAX_PAYLOAD_BYTES = 40_000;
const MAX_ENCODED_LENGTH = Math.ceil(MAX_PAYLOAD_BYTES / 3) * 4;
const MARKER_PATTERN = /^<!-- agent-goal-plan-v1:([A-Za-z0-9+/]+={0,2}) -->(?:\r?\n|$)/;

export function isTrustedAgentComment(comment) {
  return comment?.user?.login === TRUSTED_AGENT_LOGIN &&
    comment?.user?.type === "Bot";
}

/**
 * Parse a trusted GitHub Actions goal-plan checkpoint comment.
 * The marker and payload format must match createGoalPlanCheckpoint().
 */
export function parseAgentGoalPlanComment(comment) {
  if (!comment || typeof comment !== "object") {
    return { success: false, error: "Goal-plan comment must be an object." };
  }

  if (!isTrustedAgentComment(comment)) {
    return { success: false, error: "Goal-plan comment author is not the trusted GitHub Actions bot." };
  }

  if (typeof comment.body !== "string" || !comment.body) {
    return { success: false, error: "Goal-plan comment body is missing or invalid." };
  }

  const matches = comment.body.match(/<!-- agent-goal-plan-v1:/g) || [];
  if (matches.length !== 1) {
    return { success: false, error: "Goal-plan checkpoint must contain exactly one versioned marker." };
  }

  const markerMatch = MARKER_PATTERN.exec(comment.body);
  if (!markerMatch) {
    return { success: false, error: "Goal-plan checkpoint marker is malformed or is not at the start of the comment." };
  }

  const encoded = markerMatch[1];
  if (encoded.length > MAX_ENCODED_LENGTH) {
    return { success: false, error: "Goal-plan checkpoint exceeds the 40 KB limit." };
  }

  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > MAX_PAYLOAD_BYTES || bytes.toString("base64") !== encoded) {
    return { success: false, error: "Goal-plan checkpoint encoding is invalid or exceeds the 40 KB limit." };
  }

  let json;
  try {
    json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { success: false, error: "Goal-plan checkpoint payload is not valid UTF-8." };
  }

  let candidate;
  try {
    candidate = JSON.parse(json);
  } catch {
    return { success: false, error: "Goal-plan checkpoint payload is not valid JSON." };
  }

  const validation = validateGoalPlan(candidate);
  if (!validation.valid) {
    return {
      success: false,
      error: "Goal-plan checkpoint failed validation: " + validation.errors.join("; "),
    };
  }

  return { success: true, payload: validation.plan };
}
