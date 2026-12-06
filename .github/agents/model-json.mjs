/**
 * Parse one model-produced JSON object without guessing or repairing content.
 * Accepts raw JSON and a single conventional Markdown JSON fence. It never
 * extracts partial objects or silently fills missing fields.
 */
export function parseModelJsonObject(text, label = "Model") {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error(label + " returned an empty JSON response.");
  }

  const normalized = text.replace(/^\uFEFF/, "").trim();
  const candidates = [normalized];
  const fenced = normalized.match(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i);
  if (fenced) candidates.push(fenced[1].trim());

  let parseError = null;
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("top-level JSON value must be an object");
      }
      return value;
    } catch (error) {
      if (error?.message === "top-level JSON value must be an object") {
        throw new Error(label + " response " + error.message + ".");
      }
      parseError = error;
    }
  }

  const detail = String(parseError?.message || "invalid JSON syntax").slice(0, 200);
  throw new Error(label + " returned malformed JSON (" + detail + ").");
}
