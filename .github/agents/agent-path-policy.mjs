import path from "node:path";

/**
 * Shared allowlist for files the coding agents may create or modify.
 * Keep this policy fail-closed: workflow, deployment, auth, database,
 * generated artifacts, and secret-bearing paths are never writable.
 */
export function allowedFile(file) {
  if (typeof file !== "string" || file.includes("\0") || file.includes("\\")) return false;
  const normalized = path.posix.normalize(file);
  if (normalized !== file || normalized.startsWith("../") || path.posix.isAbsolute(normalized)) return false;
  const inSource = normalized.startsWith("src/");
  const inAgentOps = normalized.startsWith(".github/agents/");
  if (!inSource && !inAgentOps) return false;
  if (normalized === ".github/agents/agent-error.json") return false;
  const blocked = [
    "src/routes/subtitle-studio.tsx", "src/lib/subtitle-jobs.server.ts", "src/lib/subtitle",
    "src/lib/services.ts", "src/server.ts", "src/routes/__root.tsx",
    "src/routes/_authenticated", "src/routeTree.gen.ts",
    "src/worker-configuration.d.ts", "src/generated",
  ];
  if (blocked.some((item) => normalized === item || normalized.startsWith(item + "/"))) return false;
  if (inSource && (normalized.endsWith(".d.ts") || normalized.endsWith(".server.ts") || normalized.endsWith(".server.tsx") || /\.generated\.[a-z0-9]+$/i.test(normalized))) return false;
  const protectedNames = ["auth", "authentication", "authenticated", "session", "supabase", "secret", "secrets"];
  const segments = normalized.toLowerCase().split("/");
  if (segments.some((segment) => protectedNames.includes(segment.split(".")[0].split("-")[0]) || segment === "_authenticated")) return false;
  return inAgentOps ? /\.(mjs|js|json|md)$/.test(normalized) : /\.(tsx?|jsx?|css|json|md)$/.test(normalized);
}
