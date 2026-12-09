const PROTECTED_CONTEXT_PATHS = new Set([
  ".github/agents/gemini-broker.mjs",
  ".github/agents/gemini-broker-runtime.mjs",
]);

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
  if (PROTECTED_CONTEXT_PATHS.has(lower)) return false;
  if (lower.includes("subtitle") || lower.startsWith(".env") || lower.includes("/.env")) return false;
  const protectedSegments = ["auth", "authentication", "session", "supabase", "secret", "secrets"];
  if (lower.split("/").some((segment) => protectedSegments.includes(segment.split(".")[0].split("-")[0]))) return false;
  return ROOT_CONTEXT.has(normalized)
    || /^\.github\/agents\/.*\.(mjs|js|json|md)$/.test(normalized)
    || /^\.github\/workflows\/[^/]+\.ya?ml$/.test(normalized)
    || /^src\/(routes|lib|components|test)\/.+\.(tsx?|jsx?)$/.test(normalized)
    || /^src\/[^/]+\.test\.(tsx?|jsx?)$/.test(normalized)
    || ["src/ai-gateway.types.ts", "src/cloudflare-workers.d.ts", "src/router.tsx", "src/start.ts"].includes(normalized)
    || normalized === "src/styles.css"
    || normalized === "src/neon-ui.css";
}

function priority(file) {
  if (file === ".github/agents/PROJECT.md") return 0;
  if (file === ".github/agents/specialist-registry.json") return 1;
  if (file === "package.json" || file === "tsconfig.json" || file === "wrangler.toml" || file === "wrangler.jsonc") return 2;
  if (/^src\/(routes|lib|components|test)\//.test(file) || /^src\/[^/]+\.test\./.test(file) || ["src/ai-gateway.types.ts", "src/cloudflare-workers.d.ts", "src/router.tsx", "src/start.ts", "src/styles.css", "src/neon-ui.css"].includes(file)) return 3;
  if (file.startsWith(".github/workflows/")) return 4;
  if (file.startsWith(".github/agents/")) return 5;
  if (file === "README.md") return 8;
  if (ROOT_CONTEXT.has(file)) return 6;
  return 7;
}

function isNegatedTaskReference(task, file) {
  return task.split(/\r?\n/).some((line) => {
    const index = line.indexOf(file);
    if (index < 0) return false;
    const prefix = line.slice(0, index);
    const suffix = line.slice(index + file.length);
    return /\b(?:do not|don't|never|must not|mustn't|avoid|leave untouched|keep unchanged|preserve)\b/i.test(prefix)
      || /\b(?:do not modify|must remain unchanged|leave untouched|keep unchanged)\b/i.test(suffix);
  });
}

/** Return task-referenced files that are not explicitly protected by a negative instruction. */
export function selectRequiredTaskContextFiles(task, trackedFiles) {
  if (typeof task !== "string") throw new Error("Task text must be a string.");
  if (!Array.isArray(trackedFiles)) throw new Error("Tracked files must be an array.");
  return [...new Set(trackedFiles.filter((file) =>
    typeof file === "string" && task.includes(file) && !isNegatedTaskReference(task, file)
  ))];
}

/** Select safe context files, placing task-referenced files before general context. */
export function selectProjectContextFiles(trackedFiles, limit = 90, preferredFiles = []) {
  if (!Array.isArray(trackedFiles)) throw new Error("Tracked files must be an array.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Context file limit must be an integer from 1 to 200.");
  if (!Array.isArray(preferredFiles)) throw new Error("Preferred context files must be an array.");
  const safeFiles = [...new Set(trackedFiles.filter(isSafeContextPath))];
  const available = new Set(safeFiles);
  const preferred = [...new Set(preferredFiles.filter((file) => isSafeContextPath(file) && available.has(file)))];
  if (preferred.length > limit) throw new Error("Task references more required context files than the configured file limit.");
  const general = safeFiles
    .filter((file) => !preferred.includes(file))
    .sort((a, b) => priority(a) - priority(b) || (a < b ? -1 : a > b ? 1 : 0));
  return [...preferred, ...general].slice(0, limit);
}

/** Format context with bounded files; required task files must be complete or fail closed. */
export function formatProjectContext(entries, { maxFileChars = 12000, maxTotalChars = 80000, requiredFullPaths = [] } = {}) {
  if (!Array.isArray(entries)) throw new Error("Context entries must be an array.");
  if (!Array.isArray(requiredFullPaths)) throw new Error("Required full context paths must be an array.");
  if (!Number.isInteger(maxFileChars) || maxFileChars < 1 || !Number.isInteger(maxTotalChars) || maxTotalChars < 1) {
    throw new Error("Context character limits must be positive integers.");
  }
  const byPath = new Map(entries.filter((entry) => entry && typeof entry.path === "string").map((entry) => [entry.path, entry]));
  for (const requiredPath of requiredFullPaths) {
    const entry = byPath.get(requiredPath);
    if (!entry || typeof entry.content !== "string") throw new Error("Required task context file could not be read: " + requiredPath);
    if (entry.content.length > maxFileChars) throw new Error("Required task context file exceeds the complete-file context limit: " + requiredPath);
  }
  const chunks = [];
  let used = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.path !== "string" || typeof entry.content !== "string") continue;
    const required = requiredFullPaths.includes(entry.path);
    const header = "\n--- " + entry.path + " ---\n";
    const remaining = maxTotalChars - used;
    const available = remaining - header.length;
    if (available <= 0) {
      if (required) throw new Error("Required task context file does not fit in the total context budget: " + entry.path);
      break;
    }
    const truncated = entry.content.length > Math.min(maxFileChars, available);
    if (required && truncated) throw new Error("Required task context file would be truncated: " + entry.path);
    const marker = truncated ? "\n[truncated]" : "";
    const contentBudget = Math.min(maxFileChars, available - marker.length);
    if (contentBudget < 0) {
      if (required) throw new Error("Required task context file does not fit in the total context budget: " + entry.path);
      break;
    }
    const content = entry.content.slice(0, contentBudget);
    const chunk = header + content + (truncated ? marker : "");
    if (chunk.length > remaining) {
      if (required) throw new Error("Required task context file does not fit in the total context budget: " + entry.path);
      break;
    }
    chunks.push(chunk);
    used += chunk.length;
    if (truncated || used >= maxTotalChars) break;
  }
  return chunks.join("\n");
}
