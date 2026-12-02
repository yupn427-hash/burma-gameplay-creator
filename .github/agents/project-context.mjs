const ROOT_CONTEXT = new Set([
  "README.md",
  "package.json",
  "tsconfig.json",
  "wrangler.toml",
  "wrangler.jsonc",
  "vite.config.ts",
  "vite.config.js",
  "bunfig.toml",
]);

function isSafeContextPath(file) {
  if (typeof file !== "string" || !file || file.includes("\0") || file.includes("\\")) return false;
  const normalized = file.replace(/\\/g, "/");
  if (normalized !== file || normalized.startsWith("/") || normalized.split("/").includes("..")) return false;
  const lower = normalized.toLowerCase();
  if (lower.includes("subtitle") || lower.startsWith(".env") || lower.includes("/.env")) return false;
  const protectedSegments = ["auth", "authentication", "session", "supabase", "secret", "secrets"];
  if (lower.split("/").some((segment) => protectedSegments.includes(segment.split(".")[0].split("-")[0]))) return false;
  return ROOT_CONTEXT.has(normalized)
    || /^\.github\/agents\/.*\.(mjs|js|json|md)$/.test(normalized)
    || /^\.github\/workflows\/[^/]+\.ya?ml$/.test(normalized)
    || /^src\/(routes|lib|components)\/[^/]+\.(tsx?|jsx?)$/.test(normalized);
}

function priority(file) {
  if (ROOT_CONTEXT.has(file)) return 0;
  if (file.startsWith(".github/workflows/")) return 1;
  if (file.startsWith(".github/agents/")) return 2;
  return 3;
}

/** Select a deterministic, bounded set of non-sensitive repository context files. */
export function selectProjectContextFiles(trackedFiles, limit = 90) {
  if (!Array.isArray(trackedFiles)) throw new Error("Tracked files must be an array.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Context file limit must be an integer from 1 to 200.");
  return [...new Set(trackedFiles.filter(isSafeContextPath))]
    .sort((a, b) => priority(a) - priority(b) || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit);
}

/** Format selected files under strict per-file and total character budgets. */
export function formatProjectContext(entries, { maxFileChars = 3500, maxTotalChars = 60000 } = {}) {
  if (!Array.isArray(entries)) throw new Error("Context entries must be an array.");
  if (!Number.isInteger(maxFileChars) || maxFileChars < 1 || !Number.isInteger(maxTotalChars) || maxTotalChars < 1) {
    throw new Error("Context character limits must be positive integers.");
  }
  const chunks = [];
  let used = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.path !== "string" || typeof entry.content !== "string") continue;
    const header = "\n--- " + entry.path + " ---\n";
    const remaining = maxTotalChars - used;
    const available = remaining - header.length;
    if (available <= 0) break;
    const truncated = entry.content.length > Math.min(maxFileChars, available);
    const marker = truncated ? "\n[truncated]" : "";
    const contentBudget = Math.min(maxFileChars, available - marker.length);
    if (contentBudget < 0) break;
    const content = entry.content.slice(0, contentBudget);
    const chunk = header + content + (truncated ? marker : "");
    if (chunk.length > remaining) break;
    chunks.push(chunk);
    used += chunk.length;
    if (truncated || used >= maxTotalChars) break;
  }
  return chunks.join("\n");
}
