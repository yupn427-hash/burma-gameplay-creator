// .github/agents/import-parser.mjs

const MARKER = "<!-- agent-goal-plan-v1 -->";

export function parseAgentGoalPlanComment(commentBody, commentAuthor, eligibleOwners = []) {
  if (!commentBody || typeof commentBody !== "string") {
    return { success: false, error: "Missing or invalid comment body" };
  }

  if (!commentBody.includes(MARKER) && !commentBody.includes("agent-goal-plan-v1")) {
    return { success: false, error: "Comment lacks correct agent-goal-plan-v1 marker" };
  }

  if (eligibleOwners.length > 0 && (!commentAuthor || !eligibleOwners.includes(commentAuthor))) {
    return { success: false, error: "Comment author is not from an eligible trusted source" };
  }

  let jsonStr = "";
  const codeBlockMatch = commentBody.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch && codeBlockMatch[1]) {
    jsonStr = codeBlockMatch[1].trim();
  } else {
    const markerIndex = commentBody.indexOf(MARKER);
    const afterMarker = markerIndex !== -1 ? commentBody.slice(markerIndex + MARKER.length) : commentBody;
    const jsonMatch = afterMarker.match(/(\{[\s\S]*\})/);
    if (jsonMatch && jsonMatch[1]) {
      jsonStr = jsonMatch[1].trim();
    } else {
      jsonStr = afterMarker.trim();
    }
  }

  try {
    const payload = JSON.parse(jsonStr);
    return { success: true, payload };
  } catch (err) {
    return { success: false, error: `Malformed JSON payload: ${err.message}` };
  }
}
