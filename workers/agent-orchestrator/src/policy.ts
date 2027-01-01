// Safety policy for the agent orchestrator.
//
// Pure functions only: no network, no environment access. Everything the
// agent team is allowed to touch in phase 1 is decided here, and the unit
// tests in policy.test.ts pin the behaviour down.

export const PLAN_COMMENT_MARKER = "<!-- agent-orchestrator:dry-run-plan -->";

export const MAX_TARGET_FILES = 6;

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
    problems.push(`issue lists ${unique.length} target files; allows at most ${MAX_TARGET_FILES}`);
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

export interface ExistingTaskState {
  state: string;
  attempts: number;
  lockExpiresAt: string | null;
  updatedAt: string | null;
}

/**
 * Whether an issue that already has a task row may be processed again.
 * Planned/done tasks are terminal. Failed tasks retry up to 3 attempts.
 * Skipped tasks retry only after the issue itself is edited. A planning
 * task whose lock expired means a previous run died mid-flight.
 */
export function shouldRetryTask(
  task: ExistingTaskState,
  issueUpdatedAt: string,
  nowMs: number,
): boolean {
  if (task.state === "failed") return task.attempts < 3;
  if (task.state === "skipped") {
    return !task.updatedAt || issueUpdatedAt > task.updatedAt;
  }
  if (task.state === "planning") {
    return !task.lockExpiresAt || new Date(task.lockExpiresAt).getTime() <= nowMs;
  }
  return false;
}

/**
 * Interpret an agent_config switch value. Accepts the JSON boolean true and
 * the string "true" (dashboard/SQL editors make the string easy to write by
 * accident). Everything else is off.
 */
export function isConfigEnabled(value: unknown): boolean {
  return value === true || value === "true";
}

/** Interpret a numeric agent_config value stored as a number or numeric string. */
export function configNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/**
 * Auth headers for Supabase PostgREST, for both key generations.
 *
 * Legacy service_role keys are JWTs: PostgREST takes the role from
 * `Authorization: Bearer <jwt>`, and the gateway wants the same key in
 * `apikey`. New opaque keys (`sb_secret_...` / `sb_publishable_...`) are
 * NOT JWTs — sending one as a Bearer token makes the gateway reject the
 * request with 401 "Invalid API key". Opaque keys travel on `apikey` only;
 * the gateway maps sb_secret_ to the service_role role itself.
 *
 * Values are trimmed because dashboard paste commonly adds whitespace or a
 * trailing newline, which also yields 401.
 */
export function supabaseAuthHeaders(rawKey: string): Record<string, string> {
  const key = stripSurroundingQuotes(rawKey ?? "");
  if (key.startsWith("sb_")) return { apikey: key };
  return { apikey: key, Authorization: `Bearer ${key}` };
}

/** Classify a Supabase key for diagnostics. Never returns key material. */
export function supabaseKeyKind(rawKey: string): string {
  const key = (rawKey ?? "").trim();
  if (!key) return "empty";
  if (key.startsWith("sb_secret_")) return "sb_secret";
  if (key.startsWith("sb_publishable_")) return "sb_publishable";
  if (key.startsWith("sb_")) return "sb_other";
  if (key.split(".").length === 3) return "legacy_jwt";
  return "unknown";
}

/** Normalise SUPABASE_URL: trim, drop trailing slashes and a /rest/v1 suffix. */
export function normalizeSupabaseUrl(rawUrl: string): string {
  return stripSurroundingQuotes(rawUrl ?? "")
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/, "")
    .replace(/\/+$/, "");
}

/** Strip surrounding quotes a dashboard paste may add around a key/URL. */
export function stripSurroundingQuotes(value: string): string {
  const v = (value ?? "").trim();
  if (v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === "'" && v.endsWith("'")))) {
    return v.slice(1, -1).trim();
  }
  return v;
}

/**
 * Non-secret JWT claims for diagnostics: project ref and role only.
 * Lets an Invalid API key error say whether the pasted key belongs to a
 * different project or is the anon key, without exposing key material.
 */
export function supabaseJwtClaims(rawKey: string): { ref?: string; role?: string } {
  const key = stripSurroundingQuotes(rawKey ?? "");
  const parts = key.split(".");
  if (parts.length !== 3) return {};
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { ref?: string; role?: string };
    return { ref: json.ref, role: json.role };
  } catch {
    return {};
  }
}

// ---- Phase 2: implementation ----
export const PR_COMMENT_MARKER = "<!-- agent-orchestrator:draft-pr -->";
export const QA_COMMENT_MARKER = "<!-- agent-orchestrator:qa-result -->";
export const MAX_FILE_BYTES = 60000;

export function hasLabel(issue: { labels: Array<{ name: string } | string> }, label: string): boolean {
  return issue.labels.some((l) => (typeof l === "string" ? l : l.name) === label);
}
export function branchNameForIssue(n: number): string { return `agent/issue-${n}`; }

export interface ProposedFile { path: string; content: string }
export function validateImplementation(files: ProposedFile[], targetFiles: string[]): string[] {
  const problems: string[] = [];
  if (!files.length) problems.push("implementer returned no files");
  if (files.length > MAX_TARGET_FILES) problems.push("too many files");
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) problems.push(`duplicate file ${f.path}`);
    seen.add(f.path);
    if (!targetFiles.includes(f.path)) problems.push(`file outside approved target list: ${f.path}`);
    if (!isPathAllowed(f.path)) problems.push(`file outside allowlist: ${f.path}`);
    if (!f.content?.trim()) problems.push(`empty content: ${f.path}`);
    if (new TextEncoder().encode(f.content ?? "").length > MAX_FILE_BYTES) problems.push(`file too large: ${f.path}`);
    if (containsSecret(f.content ?? "")) problems.push(`secret scan failed: ${f.path}`);
  }
  return problems;
}

export const REVIEW_COMMENT_MARKER = "<!-- agent-orchestrator:review -->";
export function sortByPriority<T extends {labels:Array<{name:string}|string>}>(issues:T[]):T[]{
 return [...issues].sort((a,b)=>Number(hasLabel(b,"agent:priority"))-Number(hasLabel(a,"agent:priority")));
}
export function shouldSelfHeal(attempts:number){return attempts<5;}

// ---- Natural-language intake (Burmese / free text) ----
export const INTAKE_MARKER = "<!-- agent-orchestrator:natural-language-intake -->";
export interface ConvertedTask { title: string; summary: string; target_files: string[]; acceptance: string[] }
export function needsIntake(body: string): boolean {
  return parseTargetFiles(body ?? "").length === 0 && !(body ?? "").includes(INTAKE_MARKER);
}
export function buildStructuredIssueBody(original: string, task: ConvertedTask): string {
  return [INTAKE_MARKER, "## Task (auto-converted from natural language)", "", task.summary, "",
    "### Target Files", ...task.target_files.map((f) => `- \`${f}\``), "",
    "### Acceptance", ...task.acceptance.map((a) => `- ${a}`), "",
    "### Original request", original.trim()].join("\n");
}
export function sanitizeConvertedTask(raw: unknown): ConvertedTask | null {
  const t = raw as Partial<ConvertedTask> | null;
  if (!t || typeof t.title !== "string" || typeof t.summary !== "string" || !Array.isArray(t.target_files)) return null;
  const files = [...new Set(t.target_files.filter((f): f is string => typeof f === "string").map((f) => f.trim()))].slice(0, MAX_TARGET_FILES);
  if (!validateTargetFiles(files).ok) return null;
  return { title: t.title.trim().slice(0, 120), summary: t.summary.trim().slice(0, 4000), target_files: files,
    acceptance: Array.isArray(t.acceptance) ? t.acceptance.filter((a): a is string => typeof a === "string").slice(0, 8) : [] };
}
