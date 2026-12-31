// Safety policy for the agent orchestrator.
//
// Pure functions only: no network, no environment access. Everything the
// agent team is allowed to touch in phase 1 is decided here, and the unit
// tests in policy.test.ts pin the behaviour down.

export const PLAN_COMMENT_MARKER = "<!-- agent-orchestrator:dry-run-plan -->";

export const MAX_TARGET_FILES = 4;

/** Directories the agent team may propose changes in during phase 1. */
const ALLOWED_PREFIXES = ["src/", "docs/", "e2e/"];

/**
 * Paths that always need a human, even if an issue asks for them. The agent
 * must never edit its own orchestrator, CI, migrations, or build/deploy
 * configuration autonomously.
 */
const DENIED_PREFIXES = [".github/", "supabase/", "workers/", ".env"];
const DENIED_FILES = new Set([
  "package.json",
  "bun.lock",
  "bun.lockb",
  "vite.config.ts",
  "nitro.config.ts",
  "tsconfig.json",
  "eslint.config.js",
  "vitest.config.ts",
  "playwright.config.ts",
  "components.json",
]);

export function isPathAllowed(path: string): boolean {
  const normalized = path.trim().replace(/^\.\//, "");
  if (!normalized || normalized.startsWith("/") || normalized.includes("..")) {
    return false;
  }
  if (DENIED_FILES.has(normalized)) return false;
  if (DENIED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return false;
  return ALLOWED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export interface TargetFileValidation {
  ok: boolean;
  files: string[];
  problems: string[];
}

export function validateTargetFiles(files: string[]): TargetFileValidation {
  const unique = [...new Set(files.map((file) => file.trim()).filter(Boolean))];
  const problems: string[] = [];
  if (unique.length === 0) {
    problems.push("issue lists no target files");
  }
  if (unique.length > MAX_TARGET_FILES) {
    problems.push(`issue lists ${unique.length} target files; phase 1 allows at most ${MAX_TARGET_FILES}`);
  }
  for (const file of unique) {
    if (!isPathAllowed(file)) {
      problems.push(`target file is outside the phase 1 allowlist: ${file}`);
    }
  }
  return { ok: problems.length === 0, files: unique, problems };
}

/**
 * Extract the "### Target Files" bullet list from the repo's issue template.
 * Returns an empty array when the section is missing.
 */
export function parseTargetFiles(issueBody: string): string[] {
  const lines = issueBody.split("\n");
  const files: string[] = [];
  let inSection = false;
  for (const line of lines) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      inSection = heading[1].trim().toLowerCase() === "target files";
      continue;
    }
    if (!inSection) continue;
    const bullet = line.match(/^\s*[-*]\s+`?([^`\s]+)`?\s*$/);
    if (bullet) files.push(bullet[1]);
  }
  return files;
}

const SECRET_PATTERNS: RegExp[] = [
  /ghp_[A-Za-z0-9]{20,}/, // GitHub personal access token (classic)
  /github_pat_[A-Za-z0-9_]{20,}/, // GitHub fine-grained token
  /AIza[A-Za-z0-9_-]{20,}/, // Google / Gemini API key
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, // JWT (e.g. Supabase service-role key)
];

/** True when text looks like it contains a credential. Used as a last-line check before posting or committing anything. */
export function containsSecret(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

export function isTrustedAuthor(login: string, trustedAuthorsCsv: string): boolean {
  const trusted = trustedAuthorsCsv
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return trusted.includes(login.toLowerCase());
}
