import path from "node:path";

/**
 * Restrict model-generated file writes to application source, agent tooling,
 * and explicitly requested root-level Markdown documentation.
 */
export function isAllowedGeneratedFile(file) {
  if (typeof file !== "string" || file.includes("\0") || file.includes("\\")) return false;
  const normalized = path.posix.normalize(file);
  if (normalized !== file || normalized.startsWith("../") || path.posix.isAbsolute(normalized)) return false;

  const inSource = normalized.startsWith("src/");
  const inAgentOps = normalized.startsWith(".github/agents/");
  const docsRelativePath = normalized.startsWith("docs/") ? normalized.slice("docs/".length) : "";
  const inRootDocs = docsRelativePath.length > 0
    && !docsRelativePath.includes("/")
    && docsRelativePath.endsWith(".md");

  if (!inSource && !inAgentOps && !inRootDocs) return false;
  if (inAgentOps && !/\.(mjs|js|json|md)$/.test(normalized)) return false;

  const blocked = [
    "src/routes/subtitle-studio.tsx", "src/lib/subtitle-jobs.server.ts", "src/lib/subtitle",
    "src/lib/services.ts", "src/server.ts", "src/routes/__root.tsx", "src/routeTree.gen.ts",
  ];
  if (inSource && blocked.some((item) => normalized === item || normalized.startsWith(item + "/"))) return false;

  const protectedNames = ["auth", "authentication", "session", "supabase", "secret", "secrets"];
  const segments = normalized.toLowerCase().split("/");
  if (segments.some((segment) => protectedNames.includes(segment.split(".")[0].split("-")[0]))) return false;

  if (inRootDocs) return true;
  return inAgentOps
    ? /\.(mjs|js|json|md)$/.test(normalized)
    : /\.(tsx?|jsx?|css|json|md)$/.test(normalized);
}
