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

  const blockedPaths = [
    "src/routes/subtitle-studio.tsx",
    "src/lib/subtitle-jobs.server.ts",
    "src/lib/subtitle",
    "src/lib/services.ts",
    "src/server.ts",
    "src/routes/__root.tsx",
    "src/routes/_authenticated",
    "src/routeTree.gen.ts",
    "src/worker-configuration.d.ts",
    "src/generated",
    ".github/agents/agent-error.json",
    ".github/agents/generated-file-policy.mjs",
    ".github/agents/generated-file-policy.test.mjs",
    ".github/agents/agent-patch-guard.mjs",
    ".github/agents/agent-patch-guard.test.mjs",
  ];
  if (blockedPaths.some((item) => normalized === item || normalized.startsWith(item + "/"))) return false;

  const segments = normalized.toLowerCase().split("/");
  const protectedNames = new Set(["auth", "authentication", "authenticated", "session", "supabase", "secret", "secrets", "credentials", "apikey"]);
  if (segments.some((segment) => protectedNames.has(segment.split(".")[0]) || /(^|[-_.])api[-_]?key($|[-_.])/.test(segment) || /credential/i.test(segment))) return false;

  if (inSource && (
    normalized.endsWith(".d.ts")
    || normalized.endsWith(".server.ts")
    || normalized.endsWith(".server.tsx")
    || /\.generated\.[a-z0-9]+$/i.test(normalized)
  )) return false;

  if (inRootDocs) return true;
  return inAgentOps
    ? /\.(mjs|js|json|md)$/.test(normalized)
    : /\.(tsx?|jsx?|css|json|md)$/.test(normalized);
}
