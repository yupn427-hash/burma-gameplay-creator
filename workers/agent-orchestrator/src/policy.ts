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
  /sb_secret_[A-Za-z0-9_-]{10,}/, // Supabase secret key
  /\bsk-[A-Za-z0-9_-]{20,}\b/, // OpenAI-style secret key
  /xox[baprs]-[A-Za-z0-9-]{10,}/, // Slack token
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

// ---- Implement/QA state machine (issue #674 stuck QA) ----
// The 2027-01-01 live run opened draft PR #675 and then the Worker
// invocation died before recording pr_open/pr_number (no heartbeat for
// that tick, task left in "implementing" with pr_number null). QA polling
// only ran for state=pr_open, and "implementing" was not retryable, so
// the task was stuck forever: no QA comment, no self-heal. Recovery must
// therefore be a first-class transition: an "implementing" task whose
// lock has expired is checked for an already-open PR on its branch and
// adopted into pr_open (then QA), or re-implemented if no PR exists.
export type ImplementAction = "qa" | "recover_pr" | "implement" | "wait" | "skip";
export function decideImplementAction(
  existing: { state: string; attempts: number; pr_number: number | null; lock_expires_at: string | null } | null,
  nowMs: number,
): ImplementAction {
  if (!existing) return "implement";
  if (existing.state === "pr_open") return existing.pr_number ? "qa" : "recover_pr";
  if (existing.state === "implementing") {
    const lockActive = existing.lock_expires_at !== null &&
      new Date(existing.lock_expires_at).getTime() > nowMs;
    return lockActive ? "wait" : "recover_pr";
  }
  if (existing.state === "fix_needed") return existing.attempts < 5 ? "implement" : "skip";
  if (existing.state === "planned_dry_run") return "implement";
  if (existing.state === "failed") return existing.attempts < 3 ? "implement" : "skip";
  return "skip";
}


// Strict reviewer verdict: malformed output must BLOCK, never default PASS.
export function parseReviewVerdict(markdown: string): "PASS" | "BLOCK" {
  const first = (markdown ?? "").trim().split("\n")[0]?.trim();
  return first === "VERDICT: PASS" ? "PASS" : "BLOCK";
}
// QA with zero checks must not pend forever: 30-min timeout.
export function decideQaAction(checks: { total: number; pending: number; failed: number }, taskUpdatedAtMs: number, nowMs: number, noChecksTimeoutMs = 30 * 60 * 1000): "wait" | "passed" | "failed" | "no_checks_timeout" {
  if (checks.pending > 0) return "wait";
  if (checks.total === 0) return nowMs - taskUpdatedAtMs >= noChecksTimeoutMs ? "no_checks_timeout" : "wait";
  return checks.failed === 0 ? "passed" : "failed";
}
// Content evidence only: filename tokens do not prove relevance.
export function contentEvidence(taskKeywords: string[], fileContent: string): string[] {
  const content = (fileContent ?? "").toLowerCase();
  return taskKeywords.filter((k) => k.length >= 6 && content.includes(k.toLowerCase()));
}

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

// ---- Approval gate (issue #670 bypass fix) ----
// The Worker posts comments with the repo owner's token, so its comments
// carry the same trusted login as a human approval. Author alone can
// therefore never distinguish them. Two defences, both required:
// 1. Any comment carrying an orchestrator marker is the Worker's own and
//    can never approve anything.
// 2. Approval must be a line that is exactly the command. The intake
//    confirmation mentions the command inside a Burmese sentence, which
//    must not count; a human typing the command on its own line does.
export const APPROVAL_COMMAND = "/agent approve";
export const ORCHESTRATOR_COMMENT_MARKERS = [
  PLAN_COMMENT_MARKER, PR_COMMENT_MARKER, QA_COMMENT_MARKER,
  REVIEW_COMMENT_MARKER, INTAKE_MARKER,
];

export function isApprovalComment(
  body: string | null | undefined,
  login: string | null | undefined,
  trustedAuthorsCsv: string,
): boolean {
  if (!body || !login || !isTrustedAuthor(login, trustedAuthorsCsv)) return false;
  if (ORCHESTRATOR_COMMENT_MARKERS.some((marker) => body.includes(marker))) return false;
  return body.split("\n").some((line) => line.trim() === APPROVAL_COMMAND);
}

/** Burmese intake confirmation. Deliberately never contains the literal
 * approval command as one string, so it cannot trigger the gate even if
 * the marker check above regresses. */
export function buildIntakeConfirmation(task: ConvertedTask): string {
  return [INTAKE_MARKER,
    "## နားလည်ပါပြီ ✅", "",
    `Task ကို ဒီလိုနားလည်ပါတယ်: **${task.title}**`, "", task.summary, "",
    "ပြင်မယ့် file တွေ:", ...task.target_files.map((f) => `- \`${f}\``), "",
    "မှန်ရင် `/agent` `approve` လို့ သီးသန့်တစ်ကြောင်း comment ပေးပါ။ မှားရင် issue ကို ပြင်ရေးပေးပါ။"].join("\n");
}

// ---- Mode resolution (Supabase agent_mode vs Worker AGENT_MODE) ----
// Both must agree to implement; the more restrictive wins. A mismatch can
// therefore only ever downgrade implement -> dry_run, never enable code
// changes silently.
export function resolveEffectiveMode(
  workerMode: string,
  configMode: unknown,
): { mode: "dry_run" | "implement" | "disabled"; mismatch: boolean } {
  if (workerMode !== "dry_run" && workerMode !== "implement") {
    return { mode: "disabled", mismatch: false };
  }
  const config = typeof configMode === "string" ? configMode : null;
  if (config !== "dry_run" && config !== "implement") {
    // Missing/unknown config value: fall back to the Worker var alone.
    return { mode: workerMode, mismatch: false };
  }
  if (config === workerMode) return { mode: workerMode, mismatch: false };
  return { mode: "dry_run", mismatch: true };
}

// ---- Converted-task file validation (issue #670 file guessing) ----
/** A route file that only redirects elsewhere and renders nothing. Editing
 * it cannot change user-visible behaviour (e.g. src/routes/captions.tsx). */
export function isDeadRedirectRoute(path: string, content: string): boolean {
  if (!path.startsWith("src/routes/")) return false;
  const redirects = /throw\s+redirect\s*\(|redirect\s*\(\s*\{/.test(content);
  const rendersNothing = /component:\s*\(\)\s*=>\s*null/.test(content);
  return redirects && rendersNothing && content.length < 3000;
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "that", "this", "when",
  "should", "please", "make", "add", "fix", "update", "change", "improve",
  "support", "allow", "ensure", "using", "use", "new", "existing",
]);

function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 4 || STOPWORDS.has(raw)) continue;
    out.add(raw);
    if (raw.endsWith("s")) out.add(raw.slice(0, -1)); // hashtags -> hashtag
    if (raw.endsWith("ing")) out.add(raw.slice(0, -3)); // formatting -> format
  }
  return out;
}

/** Platform names and generic verbs: present in half the repo, so they
 * cannot by themselves prove a file implements a task's behaviour. */
const WEAK_EVIDENCE_TOKENS = new Set([
  "tiktok", "youtube", "facebook", "instagram", "upload", "uploading",
  "download", "start", "single", "always", "contain", "issue", "issues",
  "video", "videos", "user", "users", "data", "file", "files", "page",
  "route", "server", "client",
]);

function isTestFile(path: string): boolean {
  return /\.test\.[tj]sx?$/.test(path) || path.startsWith("e2e/");
}

/**
 * Evidence check on Gemini-chosen target files, using real file contents.
 * Rejects dead redirect routes, hallucinated paths, and existing code files
 * with no keyword overlap with the task (name-guessing). Docs and test
 * files are exempt from the overlap check. This is a guard, not proof of
 * relevance: a file can share a keyword and still be the wrong place.
 */
export function validateConvertedFiles(
  task: ConvertedTask,
  repoFiles: string[],
  contents: Map<string, string | null>,
): string[] {
  const problems: string[] = [];
  const keywords = tokens(`${task.title} ${task.summary}`);
  const repoSet = new Set(repoFiles);
  for (const file of task.target_files) {
    const content = contents.get(file) ?? null;
    if (content !== null && isDeadRedirectRoute(file, content)) {
      problems.push(`${file} is a dead redirect-only route; editing it changes nothing user-visible`);
      continue;
    }
    if (!repoSet.has(file) && !isTestFile(file) && !file.startsWith("docs/")) {
      problems.push(`${file} does not exist in the repo`);
      continue;
    }
    if (isTestFile(file) || file.startsWith("docs/") || keywords.size === 0) continue;
    const haystack = tokens(content ?? ""); // content evidence only, filename tokens do not count
    const overlaps = [...keywords].filter((k) => haystack.has(k));
    if (!overlaps.length) {
      problems.push(`${file} shows no evidence / only weak evidence of relating to the task (no domain keyword overlap in file content; filename tokens do not count)`);
      continue;
    }
    // Issue #674: src/lib/tiktok.server.ts (auth) and the upload route
    // passed on the platform/generic words "tiktok"/"upload"/"start"
    // alone, while the hashtag display/copy code lives in ideas.tsx.
    // Platform names and generic verbs are weak evidence: a file needs
    // at least two distinct strong (domain) keyword overlaps, or one
    // long specific domain term (e.g. "hashtag", "caption").
    const strongKeywords = [...keywords].filter((k) => !WEAK_EVIDENCE_TOKENS.has(k));
    if (strongKeywords.length) {
      const strong = overlaps.filter((k) => !WEAK_EVIDENCE_TOKENS.has(k));
      const enough = strong.length >= 2 || (strong.length === 1 && strong[0].length >= 6);
      if (!enough) {
        problems.push(
          `${file} shows only weak evidence of relating to the task ` +
          `(overlap: ${overlaps.join(", ")}); choose the file that actually ` +
          `implements the described behaviour, with domain terms from the task in its content`,
        );
      }
    }
  }
  return problems;
}

/** Prefer including a test file when behaviour code changes. */
export function withPreferredTestFile(task: ConvertedTask, repoFiles: string[]): ConvertedTask {
  if (task.target_files.some(isTestFile) || task.target_files.length >= MAX_TARGET_FILES) return task;
  const repoSet = new Set(repoFiles);
  for (const file of task.target_files) {
    if (!file.startsWith("src/") || isTestFile(file)) continue;
    const sibling = file.replace(/\.[tj]sx?$/, ".test.ts");
    // lib code gets a (possibly new) sibling test; elsewhere only add one
    // that already exists, to avoid inventing odd route test files.
    if (file.startsWith("src/lib/") || repoSet.has(sibling)) {
      return { ...task, target_files: [...task.target_files, sibling] };
    }
  }
  return task;
}
