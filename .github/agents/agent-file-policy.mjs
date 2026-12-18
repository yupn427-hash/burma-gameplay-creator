const ALLOWED_ROOTS = [
  "src/",
  "docs/",
  "scripts/",
  "e2e/",
  "public/",
  "tests/",
  "test/",
  "assets/",
  "tools/",
  ".github/agents/",
];

const PROTECTED_SEGMENTS = new Set([
  "auth",
  "supabase",
  "database",
  "migrations",
  "secrets",
  "secret",
  "credentials",
  "credential",
  "private",
]);

const SUPPORTED_TEXT_EXTENSIONS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".css",
  ".yml", ".yaml", ".html", ".svg", ".xml", ".txt", ".sh",
]);

const PROTECTED_FILENAMES = new Set([
  "package.json",
  "package-lock.json",
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "yarn.lock",
  "npm-shrinkwrap.json",
  "wrangler.toml",
  "wrangler.jsonc",
]);

function isProtectedSegment(segment) {
  const value = segment.toLowerCase();
  const base = value.split(".")[0];
  return PROTECTED_SEGMENTS.has(base) ||
    /(?:^|[._-])(?:auth|supabase|database|migrations|secrets?|credentials?|private)(?:[._-]|$)/i.test(value) ||
    /^\.env(?:\.|$)/i.test(value) ||
    /^routetree\.gen(?:\.|$)/i.test(value) ||
    /^(?:deploy|deployment)(?:[-_.]|$)/i.test(value) ||
    /^(?:cloudflare|wrangler)(?:[-_.]|$)/i.test(value) ||
    /(?:^|[._-])auth(?:[._-]|$)/i.test(value);
}

export function isAllowedAgentPath(path) {
  if (typeof path !== "string" || !path.trim()) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return false;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return false;
  if (segments.some(isProtectedSegment)) return false;
  const filename = segments.at(-1).toLowerCase();
  if (PROTECTED_FILENAMES.has(filename)) return false;
  const extension = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")) : "";
  if (!SUPPORTED_TEXT_EXTENSIONS.has(extension)) return false;
  if (filename === "readme.md" && segments.length === 1) return false;
  return ALLOWED_ROOTS.some((root) => path.startsWith(root));
}

export function filterAllowedAgentPaths(paths) {
  if (!Array.isArray(paths)) return [];
  return [...new Set(paths.filter(isAllowedAgentPath))].sort();
}

export function validateAgentPathList(paths, trackedFiles, { min = 1, max = 5 } = {}) {
  if (!Array.isArray(paths) || paths.length < min || paths.length > max) {
    throw new Error("Agent path list is empty or outside the permitted size limit.");
  }
  if (new Set(paths).size !== paths.length) {
    throw new Error("Agent path list contains duplicate paths.");
  }
  const tracked = new Set(Array.isArray(trackedFiles) ? trackedFiles : []);
  for (const path of paths) {
    if (!isAllowedAgentPath(path)) {
      throw new Error("Agent selected a protected or unsupported repository path: " + String(path));
    }
    if (!tracked.has(path)) {
      throw new Error("Agent selected a path that is not present in the tracked repository file list: " + path);
    }
  }
  return paths;
}

export const AGENT_ALLOWED_ROOTS = Object.freeze([...ALLOWED_ROOTS]);
