import path from "node:path";

const BLOCKED_SOURCE_PATHS = Object.freeze([
  "src/routes/subtitle-studio.tsx",
  "src/lib/subtitle-jobs.server.ts",
  "src/lib/subtitle",
  "src/lib/services.ts",
  "src/server.ts",
  "src/routes/__root.tsx",
]);
const PROTECTED_SEGMENTS = new Set(["auth", "authentication", "session", "supabase", "secret", "secrets"]);

/** Restrict agent writes to approved source, agent-ops, and Markdown documentation paths. */
export function isAllowedGeneratedFile(file) {
  if (typeof file !== "string" || file.includes("\0") || file.includes("\\")) return false;
  const normalized = path.posix.normalize(file);
  if (normalized !== file || normalized.startsWith("../") || path.posix.isAbsolute(normalized)) return false;

  const inSource = normalized.startsWith("src/");
  const inAgentOps = normalized.startsWith(".github/agents/");
  const inDocs = normalized.startsWith("docs/");
  if (!inSource && !inAgentOps && !inDocs) return false;

  if (inDocs) return /\.md$/i.test(normalized);
  if (inAgentOps) return /\.(mjs|js|json|md)$/i.test(normalized);

  if (BLOCKED_SOURCE_PATHS.some((item) => normalized === item || normalized.startsWith(item + "/"))) return false;
  const segments = normalized.toLowerCase().split("/");
  if (segments.some((segment) => PROTECTED_SEGMENTS.has(segment.split(".")[0].split("-")[0]))) return false;
  return /\.(tsx?|jsx?|css|json|md)$/i.test(normalized);
}
