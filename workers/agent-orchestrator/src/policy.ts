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

const ALLOWED_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "css", "scss",
  "md", "mdx", "json", "html", "txt",
]);
export function isPathAllowed(path: string): boolean {
  const normalized = path.trim().replace(/^\.\//, "");
  if (!normalized || normalized.startsWith("/") || normalized.includes("..")) {
    return false;
  }
  if (DENIED_FILES.has(normalized)) return false;
  if (DENIED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return false;
  // No env files anywhere in the tree (src/.env, src/x/.env.local),
  // no VCS internals, and only text source/doc extensions (audit P2):
  // binaries, images, svg (scriptable) and archives are never agent edits.
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === ".env" || seg.startsWith(".env.") || seg === ".git")) return false;
  const ext = normalized.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_EXTENSIONS.has(ext)) return false;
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
  /sbp_[A-Za-z0-9]{20,}/, // Supabase personal access token (audit P1-11)
  /\bAKIA[0-9A-Z]{16}\b/, // AWS access key id
  /glpat-[A-Za-z0-9_-]{15,}/, // GitLab personal access token
  /npm_[A-Za-z0-9]{30,}/, // npm token
  // key=value / key: value assignments with a long opaque value.
  // `api_key = process.env.X` does not match (value stops at the dot).
  /\b(?:api[_-]?key|apikey|secret|access[_-]?token|auth[_-]?token|password)\s*[:=]\s*['"]?[A-Za-z0-9_-]{16,}/i,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/, // Authorization bearer value (not `Bearer ${key}`)
  /x-goog-api-key['"]?\s*[:=]\s*['"]?[A-Za-z0-9_-]{16,}/i,
];

/** True when text looks like it contains a credential. Used as a last-line check before posting or committing anything. */
export function containsSecret(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

/** Replace every credential-shaped substring with [REDACTED]. Used
 * before persisting or posting any model output, summary, feedback or
 * error text: raw output that failed the secret scan is never stored
 * or posted verbatim (audit P1-11). */
export function redactSecrets(text: string): string {
  let out = text ?? "";
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(new RegExp(pattern.source, "g"), "[REDACTED]");
  }
  return out;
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

export const REVIEW_COMMENT_MARKER = "<!-- agent-orchestrator:review -->";
export const RETRY_CAP_MARKER = "<!-- agent-orchestrator:retry-cap -->";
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
  if (existing.state === "planned_dry_run" || existing.state === "queued") return "implement";
  if (existing.state === "failed") return existing.attempts < 3 ? "implement" : "skip";
  return "skip";
}


// Reviewer verdict parsing (audit P1-12): tolerant of markdown bold,
// leading blank lines and trailing punctuation in the first lines, but
// fail-closed: no verdict, or PASS and BLOCK both claimed, is BLOCK.
export function parseReviewVerdict(markdown: string): "PASS" | "BLOCK" {
  const lines = (markdown ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  let pass = false; let block = false;
  for (const line of lines) {
    const m = line.match(/^(?:\*\*|__)?VERDICT\s*:\s*(PASS|BLOCK)\b/i);
    if (m) { if (m[1].toUpperCase() === "PASS") pass = true; else block = true; }
  }
  return pass && !block ? "PASS" : "BLOCK";
}
// QA with zero checks must not pend forever: 30-min timeout.
export function decideQaAction(checks: { total: number; pending: number; failed: number }, taskUpdatedAtMs: number, nowMs: number, noChecksTimeoutMs = 30 * 60 * 1000): "wait" | "passed" | "failed" | "no_checks_timeout" {
  // Fail fast (audit P1-9): a completed failure will not un-fail while
  // other checks run; self-heal starts now instead of idling.
  if (checks.failed > 0) return "failed";
  if (checks.pending > 0) return "wait";
  if (checks.total === 0) return nowMs - taskUpdatedAtMs >= noChecksTimeoutMs ? "no_checks_timeout" : "wait";
  return checks.failed === 0 ? "passed" : "failed";
}
// ---- Natural-language intake (Burmese / free text) ----
export const INTAKE_MARKER = "<!-- agent-orchestrator:natural-language-intake -->";
export const LEARN_MARKER = "<!-- agent-orchestrator:learn -->";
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
  REVIEW_COMMENT_MARKER, INTAKE_MARKER, RETRY_CAP_MARKER, LEARN_MARKER,
  // APPROVAL_STALE_MARKER is declared below; its literal is listed here.
  "<!-- agent-orchestrator:approval-stale -->",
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


// ---- /agent learn (human-taught lessons) ----
// Trusted human only. A lesson is advisory guidance for future prompts;
// it can never override policy, the approval gate, or safety switches.
export const LEARN_COMMAND = "/agent learn";
export const LEARN_MAX_CHARS = 500;
const LEARN_FORBIDDEN = /(\/agent\s+approve|auto[- ]?merge|merge\s+to\s+main|kill\s*switch|agents_enabled|ignore\s+(the\s+)?(policy|rules|approval)|bypass|disable\s+(the\s+)?(gate|review|qa))/i;
export function parseLearnCommand(body: string|null|undefined, login: string|null|undefined, trustedCsv: string): string|null {
  if (!body || !login || !isTrustedAuthor(login, trustedCsv)) return null;
  if (ORCHESTRATOR_COMMENT_MARKERS.some((m)=>body.includes(m))) return null;
  for (const line of body.split("\n")) {
    const t=line.trim();
    if (!t.startsWith(LEARN_COMMAND+" ")) continue;
    const lesson=t.slice(LEARN_COMMAND.length+1).trim();
    if (!lesson || lesson.length>LEARN_MAX_CHARS) return null;
    if (containsSecret(lesson) || LEARN_FORBIDDEN.test(lesson)) return null;
    return lesson;
  }
  return null;
}
export function buildLearnConfirmation(lesson: string, commentId: number): string {
  return [LEARN_MARKER, `<!-- learn-comment:${commentId} -->`, "## သင်ယူပြီးပါပြီ 📚", "", `Lesson သိမ်းထားပါတယ်: ${lesson}`, "", "နောက်အလုပ်တွေမှာ implementer နဲ့ reviewer က ဒီ lesson ကို လိုက်နာပါမယ်။"].join("\n");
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
    const stem = (file.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
    if (GENERIC_FILE_STEMS.has(stem)) {
      const utilityTask = [...keywords].some((k) => ["util","utility","helper","format","formatter","common","shared"].includes(k));
      const strongOverlap = overlaps.filter((k) => !WEAK_EVIDENCE_TOKENS.has(k));
      if (!utilityTask || strongOverlap.length < 2) {
        problems.push(`${file} is a generic file; prefer the domain-specific file that implements this behaviour (generic utils/helpers only for explicit utility/format tasks with strong content evidence)`);
        continue;
      }
    }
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

// ---- Code upgrade 2027-01-02: error-minimising rules ----
// Live test #678: implementer rewrote a 16.3KB file whole, output was
// truncated twice, reviewer BLOCKed twice, and the reviewer feedback was
// lost because the task landed in "failed" while fixContext was only
// passed for "fix_needed". Rules below: large files are edited by
// search-replace/append (never whole-file rewrite), truncation is
// detected deterministically before the reviewer, feedback is carried
// into every retry, and retries stop at a clear cap with a report.
export const MAX_WHOLE_FILE_REWRITE_BYTES = 8000;
export const MAX_EDIT_BYTES = 8000;
export const MAX_FAILED_ATTEMPTS = 3;
export const MAX_FIX_NEEDED_ATTEMPTS = 5;

export type EditMode = "whole" | "replace" | "append";
export interface FileEdit {
  path: string;
  mode?: EditMode;
  content?: string;
  search?: string;
  replace?: string;
}

const byteLen = (s: string) => new TextEncoder().encode(s ?? "").length;

/** Deterministic truncation check: unbalanced delimiters (ignoring
 * strings/comments), unterminated string/template, or a whole-file
 * rewrite that shrinks an existing file to under half its size. */
export function detectTruncation(path: string, content: string, currentContent?: string | null): string[] {
  const problems: string[] = [];
  if (!/\.[tj]sx?$/.test(path)) return problems;
  const src = content ?? "";
  const depth = { "{": 0, "(": 0, "[": 0 };
  let state: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1] ?? "";
    if (state === "line") { if (c === "\n") state = "code"; continue; }
    if (state === "block") { if (c === "*" && n === "/") { state = "code"; i++; } continue; }
    if (state === "single" || state === "double" || state === "template") {
      if (c === "\\") { i++; continue; }
      if ((state === "single" && c === "'") || (state === "double" && c === '"') || (state === "template" && c === "`")) state = "code";
      continue;
    }
    if (c === "/" && n === "/") { state = "line"; i++; continue; }
    if (c === "/" && n === "*") { state = "block"; i++; continue; }
    if (c === "'") state = "single";
    else if (c === '"') state = "double";
    else if (c === "`") state = "template";
    else if (c === "{" || c === "(" || c === "[") depth[c]++;
    else if (c === "}") depth["{"]--;
    else if (c === ")") depth["("]--;
    else if (c === "]") depth["["]--;
  }
  if (state === "single" || state === "double" || state === "template" || state === "block")
    problems.push(`truncated output in ${path}: unterminated ${state === "block" ? "comment" : "string"}`);
  for (const [open, d] of Object.entries(depth))
    if (d !== 0) problems.push(`truncated output in ${path}: unbalanced '${open}' (depth ${d})`);
  if (currentContent && byteLen(currentContent) > MAX_WHOLE_FILE_REWRITE_BYTES &&
      byteLen(src) < byteLen(currentContent) / 2)
    problems.push(`suspicious shrink in ${path}: rewrite is under half the current file size (likely truncated)`);
  return problems;
}

/** Apply one edit deterministically. Replace requires the search text to
 * occur exactly once; append never touches existing content. */
export function applyFileEdit(current: string | null, edit: FileEdit): { content: string } | { error: string } {
  const mode = edit.mode ?? "whole";
  if (mode === "whole") {
    if (!edit.content?.trim()) return { error: `empty content: ${edit.path}` };
    return { content: edit.content };
  }
  if (current === null) return { error: `${mode} edit on non-existent file: ${edit.path}` };
  if (mode === "append") {
    if (!edit.content?.trim()) return { error: `empty append: ${edit.path}` };
    return { content: current.replace(/\n*$/, "\n") + edit.content.replace(/^\n+/, "") };
  }
  // replace
  if (!edit.search) return { error: `replace edit missing search text: ${edit.path}` };
  const first = current.indexOf(edit.search);
  if (first === -1) return { error: `search text not found in ${edit.path}` };
  if (current.indexOf(edit.search, first + 1) !== -1)
    return { error: `search text occurs more than once in ${edit.path}; include more context` };
  return { content: current.slice(0, first) + (edit.replace ?? "") + current.slice(first + edit.search.length) };
}

/** Apply all edits sequentially, in the order returned. Multiple edit
 * entries for the SAME path are allowed (multi-edit, 2027-01-02 #692:
 * fixing an import block + appending a test in one file is normal, and
 * rejecting it as "duplicate file" wasted a whole attempt). Each edit
 * sees the file as left by the previous edits for that path. A "whole"
 * edit must be the first entry for its path, otherwise it would silently
 * discard earlier edits. */
export const MAX_EDITS_PER_TASK = 18;
export function applyFileEdits(
  currentFiles: Array<{ path: string; content: string | null }>,
  edits: FileEdit[],
): { files: Array<{ path: string; content: string }> } | { error: string } {
  const state = new Map<string, string | null>(
    currentFiles.map((c) => [c.path, c.content]),
  );
  const touched: string[] = [];
  for (const e of edits) {
    const mode = e.mode ?? "whole";
    if (mode === "whole" && touched.includes(e.path))
      return { error: `whole edit for ${e.path} must be the first entry for that file; later entries must be replace/append` };
    const applied = applyFileEdit(state.get(e.path) ?? null, e);
    if ("error" in applied) return applied;
    state.set(e.path, applied.content);
    if (!touched.includes(e.path)) touched.push(e.path);
  }
  return { files: touched.map((path) => ({ path, content: state.get(path) as string })) };
}

const stripStringsAndComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, " ")
     .replace(/\/\/[^\n]*/g, " ")
     .replace(/'(?:\\.|[^'\\])*'/g, "''")
     .replace(/"(?:\\.|[^"\\])*"/g, '""')
     .replace(/`(?:\\.|[^`\\])*`/g, "``");

export function extractExportedNames(content: string): string[] {
  const names = new Set<string>();
  const src = content ?? "";
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g))
    names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g))
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  return [...names];
}

function extractImportedNames(content: string): Set<string> {
  const names = new Set<string>();
  const src = content ?? "";
  for (const m of src.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,|from)/g)) names.add(m[1]);
  for (const m of src.matchAll(/import\s*\*\s+as\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from/g))
    for (const part of m[1].split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  return names;
}

/** Deterministic import check (2027-01-02 #692): the Gemini reviewer
 * PASSed twice while the test used cleanRecapCaption without importing
 * it. Code does not get tired: any name exported by another proposed
 * file, used in this file, but neither imported nor defined locally is
 * an exact, fixable problem BEFORE the reviewer is even called. */
export function checkMissingImports(
  files: Array<{ path: string; content: string }>,
): string[] {
  const problems: string[] = [];
  for (const f of files) {
    if (!/\.[tj]sx?$/.test(f.path)) continue;
    if (/\brequire\s*\(/.test(stripStringsAndComments(f.content)))
      problems.push(`${f.path} uses require(); use ESM import instead`);
    const imported = extractImportedNames(f.content);
    const local = new Set(extractDefinedNames(f.content));
    const code = stripStringsAndComments(f.content)
      .replace(/import[\s\S]*?from\s*"";?/g, " ")
      .replace(/import\s*"";?/g, " ");
    for (const other of files) {
      if (other.path === f.path) continue;
      for (const name of extractExportedNames(other.content)) {
        if (imported.has(name) || local.has(name)) continue;
        const used = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(code);
        if (used)
          problems.push(`missing import: ${name} is used in ${f.path} but not imported there (exported from ${other.path}); add ${name} to the import list in ${f.path}`);
      }
    }
  }
  return problems;
}

/** Reviewer checklist (2027-01-02): the small reviewer model PASSed a
 * missing import twice because nothing forced a one-by-one check. This
 * deterministic list (exports per file, imports per file) goes into the
 * reviewer prompt; reviewer must tick each name before PASS. */
export function reviewerImportChecklist(
  files: Array<{ path: string; content: string }>,
): string {
  // Short by design (Abigail 2027-01-02): deterministic code checks
  // already verified syntax balance, duplicates, missing/typo imports
  // and exports before this review. The reviewer judges correctness.
  const summary = files.map((f) => `${f.path} (exports: ${extractExportedNames(f.content).join(", ") || "none"})`).join("; ");
  return [
    "Deterministic checks already PASSED (do not re-check): syntax balance, duplicate definitions/exports/imports, missing or typo imports vs sibling exports, secret/size/truncation.",
    `Files: ${summary}`,
    "Judge only: correctness vs the issue acceptance, logic edge cases, security, and whether the change fixes the user-visible problem.",
  ].join("\n");
}

/** Validate edits against size guard + truncation + imports before any
 * reviewer call. Large existing files may not be whole-file rewritten.
 * Multiple edits per file are applied sequentially (multi-edit). */
export function validateFileEdits(
  edits: FileEdit[],
  targetFiles: string[],
  currentFiles: Array<{ path: string; content: string | null }>,
): string[] {
  const problems: string[] = [];
  if (!edits.length) problems.push("implementer returned no files");
  if (edits.length > MAX_EDITS_PER_TASK) problems.push(`too many edits (max ${MAX_EDITS_PER_TASK})`);
  const distinct = new Set(edits.map((e) => e.path));
  if (distinct.size > MAX_TARGET_FILES) problems.push("too many files");
  for (const e of edits) {
    if (!targetFiles.includes(e.path)) problems.push(`file outside approved target list: ${e.path}`);
    if (!isPathAllowed(e.path)) problems.push(`file outside allowlist: ${e.path}`);
    const current = currentFiles.find((c) => c.path === e.path)?.content ?? null;
    const mode = e.mode ?? "whole";
    const payload = mode === "replace" ? (e.replace ?? "") : (e.content ?? "");
    if (byteLen(payload) > MAX_EDIT_BYTES && mode !== "whole")
      problems.push(`edit too large for ${e.path}: split into smaller edits`);
    if (mode === "whole") {
      if (current !== null && byteLen(current) > MAX_WHOLE_FILE_REWRITE_BYTES)
        problems.push(`${e.path} is ${byteLen(current)} bytes; whole-file rewrite is forbidden over ${MAX_WHOLE_FILE_REWRITE_BYTES} bytes — use mode "replace" or "append"`);
      if (byteLen(payload) > MAX_FILE_BYTES) problems.push(`file too large: ${e.path}`);
    }
    if (containsSecret(payload) || containsSecret(e.search ?? ""))
      problems.push(`secret scan failed: ${e.path}`);
  }
  if (problems.length) return problems;
  const applied = applyFileEdits(currentFiles, edits);
  if ("error" in applied) return [applied.error];
  for (const f of applied.files) {
    // Final size check (audit P2): append/replace must not grow a file
    // past the cap that whole-file writes already obey.
    if (byteLen(f.content) > MAX_FILE_BYTES)
      problems.push(`final file too large: ${f.path} would be ${byteLen(f.content)} bytes (max ${MAX_FILE_BYTES})`);
    const current = currentFiles.find((c) => c.path === f.path)?.content ?? null;
    const wholeFirst = (edits.find((e) => e.path === f.path)?.mode ?? "whole") === "whole";
    problems.push(...detectTruncation(f.path, f.content, wholeFirst ? current : null));
  }
  // Import check needs sibling files too: unchanged target files count
  // as export sources, proposed files override their current content.
  const merged = new Map<string, string>();
  for (const c of currentFiles) if (c.content !== null) merged.set(c.path, c.content);
  for (const f of applied.files) merged.set(f.path, f.content);
  problems.push(...checkMissingImports(
    [...merged.entries()].map(([path, content]) => ({ path, content })),
  ));
  // Deterministic pre-reviewer checks (duplicates, typo imports, merge
  // markers, new TODOs). Only NEW problems block: a pre-existing issue
  // in a file must not fail an unrelated edit.
  const mergedFiles = [...merged.entries()].map(([path, content]) => ({ path, content }));
  for (const f of applied.files) {
    const current = currentFiles.find((c) => c.path === f.path)?.content ?? null;
    const before = new Set(current === null ? [] : deterministicFileProblems({ path: f.path, content: current }, mergedFiles));
    for (const problem of deterministicFileProblems(f, mergedFiles))
      if (!before.has(problem)) problems.push(problem);
    const todoCount = (text: string) => (text.match(/\b(TODO|FIXME|XXX)\b/g) ?? []).length;
    if (todoCount(f.content) > todoCount(current ?? ""))
      problems.push(`new TODO/FIXME placeholder in ${f.path}; implement it fully instead of leaving a placeholder`);
  }
  return problems;
}

/** Names already defined in a file, for the implementer prompt rule
 * "use exactly these names, invent no new spellings". */
export function extractDefinedNames(content: string): string[] {
  const names = new Set<string>();
  for (const m of (content ?? "").matchAll(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|(?:export\s+)?(?:const|let|class|interface|type)\s+([A-Za-z_$][\w$]*)/g))
    names.add(m[1] ?? m[2]);
  return [...names].slice(0, 60);
}

/** Prompt rules for the implementer: exact names, format, example,
 * forbidden actions, size limits. Rules reduce errors; deterministic
 * validation + reviewer still catch what slips through. */
export function buildImplementerRules(
  currentFiles: Array<{ path: string; content: string | null }>,
): string {
  const lines = [
    "RULES (follow exactly; violations are rejected automatically before review):",
    `1. Files over ${MAX_WHOLE_FILE_REWRITE_BYTES} bytes must NOT be rewritten whole. Use mode "replace" (search = exact existing text occurring once, replace = new text) or mode "append" (content added at end). Small/new files may use mode "whole".`,
    `2. Each edit payload must be under ${MAX_EDIT_BYTES} bytes. Keep changes minimal.`,
    "3. Use ONLY the exact names listed per file below. Do not invent new spellings of existing names, do not rename anything, do not duplicate an existing function.",
    "4. Return ONLY JSON, no markdown fences, no explanations outside JSON.",
    "5. Forbidden: secrets, placeholder TODOs, deleting unrelated code, changing files not listed, new imports of packages not already used in the file.",
    "6. MULTI-EDIT: you MAY return several edit entries for the same path; they are applied in order, each seeing the result of the previous ones. Prefer small replace/append entries over rewriting a whole file (less output, less truncation risk). A whole entry must be the FIRST entry for its path. Each replace search text must occur exactly once in the file as left by your earlier entries.",
    "7. IMPORTS: if a test or other file uses a helper you add or that already exists in a sibling file, add that exact name to the import list of the using file in the same response (a separate small replace entry for the import block is fine). Never use require(); ESM import only. A deterministic check rejects missing imports before review.",
    'Example edit: {"path":"src/lib/example.ts","mode":"append","content":"\\nexport function cleanCaption(text: string): string {\\n  return text.replace(/\\\\s+/g, \' \').trim();\\n}\\n"}',
    "",
    "Existing names per file (exact spellings):",
  ];
  for (const f of currentFiles) {
    const names = f.content ? extractDefinedNames(f.content) : [];
    lines.push(`- ${f.path} (${f.content ? byteLen(f.content) : 0} bytes${f.content ? "" : ", new file"}): ${names.length ? names.join(", ") : "(none)"}`);
  }
  return lines.join("\n");
}

/** Feedback carried into a retry: reviewer BLOCK, QA failure, or policy
 * rejection from the previous attempt. Empty when there is none. */
export function retryFeedback(
  existing: { state: string; last_error: string | null } | null,
): string {
  if (!existing?.last_error) return "";
  if (existing.state !== "fix_needed" && existing.state !== "failed") return "";
  return existing.last_error.slice(0, MAX_FEEDBACK_CHARS);
}

/** True when retries are exhausted and the task must stop and report
 * instead of looping. */
export function retryCapReached(
  existing: { state: string; attempts: number } | null,
): boolean {
  if (!existing) return false;
  if (existing.state === "failed") return existing.attempts >= MAX_FAILED_ATTEMPTS;
  if (existing.state === "fix_needed") return existing.attempts >= MAX_FIX_NEEDED_ATTEMPTS;
  // Died mid-implementation repeatedly (#686): recovery must report the
  // cap instead of silently returning null every cycle.
  if (existing.state === "implementing") return existing.attempts >= MAX_FAILED_ATTEMPTS;
  return false;
}

/** State after a failed attempt: fixable failures (reviewer BLOCK,
 * truncation, policy) go to fix_needed with feedback preserved, until
 * the cap; then failed. */
export function stateAfterFailure(attempts: number): "fix_needed" | "failed" {
  return attempts < MAX_FIX_NEEDED_ATTEMPTS ? "fix_needed" : "failed";
}

// ---- Exact feedback 2027-01-02: reviewer/QA must state the exact error ----
// Live test #678: QA feedback was only "1/4 checks failed", so self-heal
// guessed, renamed a helper, and broke the test import. Feedback must
// name the failing check, file, line and error text so the fix is exact.
export const MAX_FEEDBACK_CHARS = 3500;

export interface FailedCheckDetail {
  name: string;
  conclusion: string | null;
  detailsUrl?: string | null;
  outputTitle?: string | null;
  outputSummary?: string | null;
  outputText?: string | null;
  annotations?: Array<{ path?: string; startLine?: number; title?: string; message?: string }>;
}

/** Lines from CI output that look like errors, capped. Keeps the exact
 * failing test/file/line text instead of a vague count. */
export function extractErrorLines(text: string, maxLines = 12): string[] {
  const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
  const lines = (text ?? "").replace(ansi, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const hit = /(fail|error|✕|×|expected|received|assert|not ok|exception|cannot find|is not defined|no such|lint|warning.*rule)/i;
  const picked = lines.filter((l) => hit.test(l));
  return (picked.length ? picked : lines.slice(-maxLines)).slice(0, maxLines)
    .map((l) => l.slice(0, 300));
}

/** Exact QA feedback for self-heal: which check failed, annotations with
 * file:line, and error excerpt. Capped at MAX_FEEDBACK_CHARS. */
export function formatQaFeedback(
  prNumber: number,
  checks: { total: number; failed: number },
  failedChecks: FailedCheckDetail[] = [],
): string {
  const lines = [
    `QA checks failed on PR #${prNumber}: ${checks.failed}/${checks.total} failed.`,
    "Fix ONLY the exact errors below. Do not rename helpers, functions or imports that are not named in an error.",
  ];
  for (const c of failedChecks.slice(0, 4)) {
    lines.push("", `Failed check: ${c.name} (conclusion: ${c.conclusion ?? "unknown"})`);
    if (c.detailsUrl) lines.push(`Details: ${c.detailsUrl}`);
    for (const a of (c.annotations ?? []).slice(0, 10)) {
      const loc = a.path ? `${a.path}${a.startLine ? `:${a.startLine}` : ""}` : "(no file)";
      lines.push(`- ${loc} ${a.title ? `[${a.title}] ` : ""}${(a.message ?? "").slice(0, 300)}`);
    }
    const excerpt = extractErrorLines([c.outputTitle, c.outputSummary, c.outputText].filter(Boolean).join("\n"));
    if (excerpt.length) lines.push("Error excerpt:", ...excerpt.map((l) => `  ${l}`));
  }
  if (!failedChecks.length)
    lines.push("No check detail was available from the API; inspect the PR checks and fix the failing job only.");
  return lines.join("\n").slice(0, MAX_FEEDBACK_CHARS);
}

/** Reviewer BLOCK findings must be exact: a target file location and a
 * "Fix:" instruction. Vague/malformed BLOCKs still BLOCK (fail closed)
 * but are flagged so self-heal knows the location was not stated. */
export function assessReviewFeedback(
  markdown: string,
  targetFiles: string[],
): { verdict: "PASS" | "BLOCK"; exact: boolean; feedback: string } {
  const verdict = parseReviewVerdict(markdown);
  const body = (markdown ?? "").trim();
  if (verdict === "PASS") return { verdict, exact: true, feedback: body.slice(0, MAX_FEEDBACK_CHARS) };
  const mentionsFile = targetFiles.some((f) => body.includes(f));
  const hasFix = /\bfix\s*:/i.test(body);
  const exact = mentionsFile && hasFix;
  const feedback = exact
    ? body.slice(0, MAX_FEEDBACK_CHARS)
    : [
        body.slice(0, 2000),
        "",
        "NOTE: reviewer BLOCK did not state an exact file location and Fix: instruction.",
        `Inspect ONLY these target files for the problem described above: ${targetFiles.join(", ")}.`,
        "Fix only that problem. Do not rename helpers, functions or imports.",
      ].join("\n").slice(0, MAX_FEEDBACK_CHARS);
  return { verdict, exact, feedback };
}

// ---- Lesson storage, relevance selection, wrong-lesson guard ----
// Lessons are stored unlimited in Supabase (agent_events). Showing them
// is the scarce resource: only lessons relevant to THIS task (or pinned
// human-taught lessons) enter a prompt. If nothing is relevant, show
// nothing — a wrong lesson is worse than no lesson (Abigail 2027-01-02).
export const GENERIC_FILE_STEMS = new Set(["utils","util","helpers","helper","common","index","shared","misc"]);
export interface LessonRecord { lesson: string; source?: string; pinned?: boolean }
export const LESSON_PROMPT_CAP = 12;
export const LESSON_PROMPT_CHAR_CAP = 3000;
export const LESSON_PINNED_CAP = 5;
export const LESSON_RELEVANCE_THRESHOLD = 6; // tightened 2027-01-02 (#686 half-relevant lessons shown); keyword overlap now weighs 3

const LESSON_STOPWORDS = new Set(["the","and","for","with","from","that","this","issue","agent","task","files","file","when","then","into","must","should","verify","locally","plan","passed","failed","first","try","checks","check","using","use","used","not","are","was","were","has","have","will","can","all","any","per","via"]);
export function lessonTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9\u1000-\u109f]+/)) {
    const t = raw.trim();
    let stem = t;
    if (stem.length > 6 && stem.endsWith("ing")) stem = stem.slice(0, -3);
    else if (stem.length > 5 && stem.endsWith("ed")) stem = stem.slice(0, -2);
    else if (stem.length > 5 && /(sses|xes|ches|shes)$/.test(stem)) stem = stem.slice(0, -2);
    else if (stem.length > 4 && stem.endsWith("s")) stem = stem.slice(0, -1);
    if (stem.length >= 4 && !LESSON_STOPWORDS.has(stem)) out.add(stem);
  }
  return out;
}
export function normalizeLesson(lesson: string): string {
  return lesson.toLowerCase().replace(/\s+/g, " ").replace(/[.!]+$/g, "").trim();
}
/** Exact-format lesson: area/file, the mistake, how to avoid/fix it. */
export function formatExactLesson(area: string, mistake: string, fix: string): string {
  return `[${area}] Mistake: ${mistake} Fix: ${fix}`.slice(0, 500);
}
/** QA lesson with the EXACT error first (#692): slicing the feedback head
 * kept only the header and cut off the file:line error, so the stored
 * lesson taught nothing. Exact annotation/error lines go first. */
export function formatQaLesson(area: string, issueNumber: number, qaFeedback: string): string {
  const exact = (qaFeedback ?? "").split("\n").map((l) => l.trim()).filter((l) =>
    /^-\s+\S+:\d+/.test(l) || /cannot find|is not defined|unexpected|error/i.test(l),
  ).slice(0, 3);
  const detail = exact.length ? exact.join(" | ") : (qaFeedback ?? "").slice(0, 200);
  return formatExactLesson(area,
    `QA failed on issue #${issueNumber}: ${detail}`,
    "fix the exact failing check/file:line above before opening the PR; verify imports and tests for these files");
}
/** Drop exact and near-duplicate lessons (token overlap >= 85%). */
export function dedupeLessons(records: LessonRecord[]): LessonRecord[] {
  const kept: Array<{ rec: LessonRecord; norm: string; tokens: Set<string> }> = [];
  for (const rec of records) {
    const lesson = rec.lesson?.trim();
    if (!lesson) continue;
    const norm = normalizeLesson(lesson);
    const tokens = lessonTokens(lesson);
    const dup = kept.some((k) => k.norm === norm || (tokens.size > 0 && k.tokens.size > 0 &&
      [...tokens].filter((t) => k.tokens.has(t)).length / Math.max(tokens.size, k.tokens.size) >= 0.85));
    if (!dup) kept.push({ rec: { ...rec, lesson }, norm, tokens });
  }
  return kept.map((k) => k.rec);
}
export interface SelectedLesson { lesson: string; score: number; pinned: boolean }
export function scoreLessonRelevance(rec: LessonRecord, taskText: string, targetFiles: string[]): number {
  const lesson = rec.lesson.toLowerCase();
  const lessonTokenSet = lessonTokens(rec.lesson);
  let score = 0;
  for (const f of targetFiles) {
    const path = f.toLowerCase();
    const base = path.split("/").pop() ?? "";
    const stem = base.replace(/\.(test|spec)\./, ".").replace(/\.[^.]+$/, "");
    if (lesson.includes(path)) score += 10;
    else if (base && lesson.includes(base)) score += 6;
    else if (stem.length >= 4 && !GENERIC_FILE_STEMS.has(stem) && lessonTokenSet.has(stem)) score += 5; // exact token, not substring (caption != captionsmith)
    const dir = path.split("/").slice(0, -1).join("/");
    if (dir.split("/").length >= 3 && lesson.includes(dir)) score += 4; // src/lib alone is too generic to prove relevance
    if (/\.test\.|\.spec\./.test(path) && /\btest/.test(lesson)) score += 1; // "test" alone is weak evidence
  }
  const taskTokens = lessonTokens(taskText + " " + targetFiles.join(" "));
  const overlap = [...lessonTokenSet].filter((t) => taskTokens.has(t));
  // Longer/specific tokens weigh more than short generic ones.
  score += Math.min(overlap.reduce((n, t) => n + (t.length >= 8 ? 4 : 3), 0), 12);
  return score;
}
/**
 * Select lessons for one task. Pinned/human-taught lessons are always
 * eligible (capped). Others must clear the relevance threshold — recent
 * but unrelated lessons are never shown. Total count and chars capped.
 */
export function selectRelevantLessons(
  records: LessonRecord[], taskText: string, targetFiles: string[],
  opts: { cap?: number; charCap?: number; threshold?: number } = {},
): SelectedLesson[] {
  const cap = opts.cap ?? LESSON_PROMPT_CAP;
  const charCap = opts.charCap ?? LESSON_PROMPT_CHAR_CAP;
  const threshold = opts.threshold ?? LESSON_RELEVANCE_THRESHOLD;
  const scored = dedupeLessons(records).map((rec) => {
    const pinned = rec.pinned === true || rec.source === "human_learn";
    return { lesson: rec.lesson, pinned, score: scoreLessonRelevance(rec, taskText, targetFiles) };
  }).filter((s) => s.pinned || s.score >= threshold);
  scored.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.score - a.score);
  const out: SelectedLesson[] = [];
  let chars = 0; let pinnedCount = 0;
  for (const s of scored) {
    if (out.length >= cap) break;
    if (s.pinned && pinnedCount >= LESSON_PINNED_CAP) continue;
    if (chars + s.lesson.length > charCap && out.length > 0) continue;
    out.push(s); chars += s.lesson.length;
    if (s.pinned) pinnedCount++;
  }
  return out;
}

// ---- Audit fixes 2027-01-02 (P0): approval binding, HOL, base staleness ----
export const APPROVAL_STALE_MARKER = "<!-- agent-orchestrator:approval-stale -->";
export function approvalStaleMarker(issueHash: string): string {
  return `${APPROVAL_STALE_MARKER}<!-- approval-stale:${issueHash} -->`;
}
/** FNV-1a hash of the exact issue title+body an approval/plan was made
 * against. Any later edit changes it, invalidating the old approval,
 * plan and reviewed files (audit P0-4). */
export function issueContentHash(title: string, body: string | null | undefined): string {
  const text = `${title ?? ""}\n${body ?? ""}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
export interface ApprovalBinding {
  /** Latest trusted "/agent approve" comment time, or null. */
  approvalAt: string | null;
  /** Last issue body edit time (GraphQL userContentEdits), or null. */
  lastEditedAt: string | null;
  /** Approval must be after this epoch (set when an edit invalidated one). */
  approvalEpoch: string | null;
  labelApproved: boolean;
  storedHash: string | null;
  currentHash: string;
}
/** An approval is current only for the exact issue content it approved:
 * a comment approval must postdate the last body edit and any
 * invalidation epoch; a label approval (no timestamp available) counts
 * only when the stored content hash still matches, or on first sight
 * (the hash is then recorded and later edits invalidate it). */
export function approvalIsCurrent(b: ApprovalBinding): boolean {
  if (b.approvalAt &&
      (!b.approvalEpoch || b.approvalAt > b.approvalEpoch) &&
      (!b.lastEditedAt || b.approvalAt >= b.lastEditedAt)) return true;
  if (b.labelApproved && !b.approvalEpoch &&
      (!b.storedHash || b.storedHash === b.currentHash)) return true;
  return false;
}
/** True when an approval/plan exists but the issue changed under it. */
export function approvalIsStale(b: ApprovalBinding): boolean {
  if (approvalIsCurrent(b)) return false;
  if (b.storedHash && b.storedHash !== b.currentHash) return true;
  if (b.approvalAt && b.lastEditedAt && b.approvalAt < b.lastEditedAt) return true;
  return false;
}
/** Head-of-line blocking fix (audit P0-1): only an expensive outcome
 * (a plan, an implementation, or a Gemini-burning failure) ends the
 * scan. Capped/failed-cheap/poison/QA outcomes continue to the next
 * issue so one bad issue can never starve the queue. */
export function isExpensiveSummary(s: { status: string; expensive?: boolean }): boolean {
  return s.expensive === true || s.status === "pr_open" || s.status === "planned_dry_run";
}
export const MAX_ISSUES_SCANNED_PER_TICK = 10;
/** Files whose main-branch SHA moved since implementation read them.
 * Writing reviewed content over a newer main would silently revert
 * someone else's change (audit P0-5). */
export function baseStaleFiles(
  baseShas: Record<string, string | null> | undefined,
  currentShas: Record<string, string | null>,
): string[] {
  if (!baseShas) return [];
  return Object.keys(baseShas).filter((f) => (baseShas[f] ?? null) !== (currentShas[f] ?? null));
}

// ---- Audit fixes 2027-01-02 (P1) ----
/** Per-attempt comment markers (audit P1-8): a second QA result, PR or
 * retry-cap report for a later attempt must not be suppressed by the
 * marker from an earlier attempt. Base marker kept first so existing
 * orchestrator-comment detection still matches. */
export function qaResultMarker(prNumber: number, attempts: number, passed: boolean): string {
  return `${QA_COMMENT_MARKER}<!-- qa-result:pr-${prNumber}:attempt-${attempts}:${passed ? "passed" : "failed"} -->`;
}
export function prMarker(prNumber: number): string {
  return `${PR_COMMENT_MARKER}<!-- draft-pr:${prNumber} -->`;
}
export function retryCapMarker(attempts: number): string {
  return `${RETRY_CAP_MARKER}<!-- retry-cap:attempt-${attempts} -->`;
}

export interface CheckRunLike { id: number; name: string; status: string; conclusion: string | null }
export interface CommitStatusLike { context: string; state: string }
/** Latest run per check name (audit P1-9): a re-run supersedes the old
 * result for the same check instead of counting both. */
export function latestCheckRuns<T extends CheckRunLike>(runs: T[]): T[] {
  const byName = new Map<string, T>();
  for (const r of runs) {
    const prev = byName.get(r.name);
    if (!prev || r.id > prev.id) byName.set(r.name, r);
  }
  return [...byName.values()];
}
/** QA summary over latest check-runs PLUS commit statuses (legacy
 * status contexts are invisible in check-runs alone). A status whose
 * context duplicates a check name is skipped to avoid double-count. */
export function summarizeChecks(
  runs: CheckRunLike[],
  statuses: CommitStatusLike[] = [],
): { total: number; completed: number; failed: number; pending: number; failedNames: string[] } {
  const latest = latestCheckRuns(runs);
  const names = new Set(latest.map((r) => r.name));
  let total = latest.length;
  let completed = latest.filter((r) => r.status === "completed").length;
  let failed = latest.filter((r) => r.status === "completed" &&
    !["success", "neutral", "skipped"].includes(r.conclusion ?? "")).length;
  let pending = latest.filter((r) => r.status !== "completed").length;
  const failedNames = latest.filter((r) => r.status === "completed" &&
    !["success", "neutral", "skipped"].includes(r.conclusion ?? "")).map((r) => r.name);
  for (const st of statuses) {
    if (names.has(st.context)) continue;
    total++;
    if (st.state === "success") completed++;
    else if (st.state === "failure" || st.state === "error") { completed++; failed++; failedNames.push(st.context); }
    else pending++;
  }
  return { total, completed, failed, pending, failedNames };
}

/** Reviewer unified diff (Abigail 2027-01-02): changed regions only,
 * as proper hunks with 3 lines of surrounding context — never head/tail
 * excerpts. LCS line diff; very large files fall back to a single
 * prefix/suffix-trimmed hunk to bound Worker CPU. */
export function buildReviewDiff(path: string, before: string | null, after: string): string {
  const b = after.split("\n");
  if (before === null) {
    const shown = b.slice(0, 160).map((l) => `+ ${l}`);
    if (b.length > 160) shown.push(`+ ... [${b.length - 160} more added lines]`);
    return [`--- ${path} (new file, ${b.length} lines) ---`, ...shown].join("\n").slice(0, 7000);
  }
  if (before === after) return `--- ${path} (unchanged) ---`;
  const a = before.split("\n");
  type Op = { kind: " " | "-" | "+"; line: string; aNo: number; bNo: number };
  let ops: Op[];
  if (a.length > 1500 || b.length > 1500) {
    // Prefix/suffix trim fallback for huge files.
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length - 1; let endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }
    ops = [];
    for (let i = Math.max(0, start - 3); i < start; i++) ops.push({ kind: " ", line: a[i], aNo: i + 1, bNo: i + 1 });
    for (let i = start; i <= endA; i++) ops.push({ kind: "-", line: a[i], aNo: i + 1, bNo: start + 1 });
    for (let i = start; i <= endB; i++) ops.push({ kind: "+", line: b[i], aNo: endA + 2, bNo: i + 1 });
    for (let i = endA + 1; i <= Math.min(a.length - 1, endA + 3); i++) ops.push({ kind: " ", line: a[i], aNo: i + 1, bNo: endB + 1 + (i - endA) });
    return [`--- ${path} (diff, large file) ---`, ...ops.map((o) => `${o.kind} ${o.line}`)].join("\n").slice(0, 7000);
  }
  // LCS table over lines.
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  ops = [];
  let i = 0; let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { ops.push({ kind: " ", line: a[i], aNo: i + 1, bNo: j + 1 }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ kind: "-", line: a[i], aNo: i + 1, bNo: j + 1 }); i++; }
    else { ops.push({ kind: "+", line: b[j], aNo: i + 1, bNo: j + 1 }); j++; }
  }
  while (i < a.length) { ops.push({ kind: "-", line: a[i], aNo: i + 1, bNo: j + 1 }); i++; }
  while (j < b.length) { ops.push({ kind: "+", line: b[j], aNo: i + 1, bNo: j + 1 }); j++; }
  // Group into hunks with 3 context lines; merge hunks whose context overlaps.
  const CTX = 3;
  const changedIdx = ops.map((o, idx) => (o.kind !== " " ? idx : -1)).filter((x) => x >= 0);
  if (!changedIdx.length) return `--- ${path} (unchanged) ---`;
  const ranges: Array<[number, number]> = [];
  for (const idx of changedIdx) {
    const lo = Math.max(0, idx - CTX); const hi = Math.min(ops.length - 1, idx + CTX);
    const last = ranges[ranges.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else ranges.push([lo, hi]);
  }
  const lines = [`--- ${path} (unified diff) ---`];
  const MAX_HUNKS = 12;
  for (const [lo, hi] of ranges.slice(0, MAX_HUNKS)) {
    const hunk = ops.slice(lo, hi + 1);
    const aStart = hunk.find((o) => o.kind !== "+")?.aNo ?? hunk[0].aNo;
    const bStart = hunk.find((o) => o.kind !== "-")?.bNo ?? hunk[0].bNo;
    const aCount = hunk.filter((o) => o.kind !== "+").length;
    const bCount = hunk.filter((o) => o.kind !== "-").length;
    lines.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
    for (const o of hunk) lines.push(`${o.kind} ${o.line}`);
  }
  if (ranges.length > MAX_HUNKS) lines.push(`... [${ranges.length - MAX_HUNKS} more hunks omitted]`);
  return lines.join("\n").slice(0, 7000);
}

/** Deep implementer JSON schema validation (audit P1-13): shape errors
 * trigger the immediate JSON retry with the exact problem named,
 * instead of crashing later in apply/validate. */
export function validateImplementerJson(parsed: unknown): string | null {
  const t = parsed as { summary?: unknown; files?: unknown } | null;
  if (!t || typeof t !== "object") return "implementer output is not a JSON object";
  if (typeof t.summary !== "string" || !t.summary.trim()) return "implementer JSON missing summary string";
  if (t.summary.length > 2000) return "implementer summary too long";
  if (!Array.isArray(t.files) || t.files.length === 0) return "implementer JSON missing files array";
  if (t.files.length > MAX_EDITS_PER_TASK) return `implementer returned too many edits (max ${MAX_EDITS_PER_TASK})`;
  for (const [i, f] of t.files.entries()) {
    const e = f as Record<string, unknown> | null;
    if (!e || typeof e !== "object") return `files[${i}] is not an object`;
    if (typeof e.path !== "string" || !e.path.trim()) return `files[${i}] missing path string`;
    const mode = e.mode ?? "whole";
    if (mode !== "whole" && mode !== "replace" && mode !== "append")
      return `files[${i}] (${e.path}) has invalid mode ${JSON.stringify(e.mode)}`;
    if (mode === "replace") {
      if (typeof e.search !== "string" || !e.search) return `files[${i}] (${e.path}) replace edit missing search string`;
      if (typeof e.replace !== "string") return `files[${i}] (${e.path}) replace edit missing replace string`;
    } else if (typeof e.content !== "string" || !e.content.trim()) {
      return `files[${i}] (${e.path}) ${mode} edit missing content string`;
    }
    for (const k of ["content", "search", "replace"] as const) {
      if (typeof e[k] === "string" && (e[k] as string).length > 70_000)
        return `files[${i}] (${e.path}) ${k} is implausibly large`;
    }
  }
  return null;
}

/** Deep converted-task JSON schema validation (audit P1-13). */
export function validateConvertedJson(parsed: unknown): string | null {
  const t = parsed as Record<string, unknown> | null;
  if (!t || typeof t !== "object") return "converted task is not a JSON object";
  if (typeof t.title !== "string" || !t.title.trim()) return "converted task missing title string";
  if (typeof t.summary !== "string" || !t.summary.trim()) return "converted task missing summary string";
  if (!Array.isArray(t.target_files) || t.target_files.length === 0)
    return "converted task missing target_files array";
  if (t.target_files.some((f) => typeof f !== "string" || !f.trim()))
    return "converted task target_files must all be non-empty strings";
  if (t.acceptance !== undefined &&
      (!Array.isArray(t.acceptance) || t.acceptance.some((a) => typeof a !== "string")))
    return "converted task acceptance must be an array of strings";
  return null;
}

/** Intake backoff (audit P1-6): a failing conversion must not burn
 * Gemini quota every tick. 15m -> 1h -> 6h -> wait for issue edit. */
export function intakeBackoffMs(failures: number): number | null {
  if (failures <= 1) return 15 * 60 * 1000;
  if (failures === 2) return 60 * 60 * 1000;
  if (failures === 3) return 6 * 60 * 60 * 1000;
  return null;
}
export interface IntakeState { failures: number; next_retry_at: string | null; issue_updated_at: string }
export function intakeRetryDue(intake: IntakeState | undefined, issueUpdatedAt: string, nowMs: number): boolean {
  if (!intake) return true;
  if (issueUpdatedAt > intake.issue_updated_at) return true; // Abigail edited it: retry now
  return intake.next_retry_at !== null && nowMs >= Date.parse(intake.next_retry_at);
}

// ---- Deterministic pre-reviewer checks (Abigail 2027-01-02) ----
// Code checks what code can check, BEFORE the reviewer model is called:
// syntax balance (detectTruncation), duplicate definitions/exports/
// imports/test titles, typo imports against sibling exports, merge
// markers, new TODO placeholders. Fewer model fails, less model load;
// the reviewer then only judges correctness against the acceptance.
export interface ImportSpec { names: string[]; defaultName: string | null; source: string }
export function extractImportsWithSource(content: string): ImportSpec[] {
  const out: ImportSpec[] = [];
  const src = content ?? "";
  for (const m of src.matchAll(/import\s+(?:type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g)) {
    const clause = m[1].trim(); const source = m[2];
    const names: string[] = [];
    let defaultName: string | null = null;
    const brace = clause.match(/\{([^}]*)\}/);
    if (brace) {
      for (const part of brace[1].split(",")) {
        const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim();
        if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.push(name);
      }
    }
    const beforeBrace = clause.replace(/\{[^}]*\}/, "").replace(/,\s*$/, "").trim();
    const ns = beforeBrace.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
    if (ns) names.push(ns[1]);
    else if (/^[A-Za-z_$][\w$]*$/.test(beforeBrace)) defaultName = beforeBrace;
    out.push({ names, defaultName, source });
  }
  return out;
}
function duplicateNames(names: string[]): string[] {
  const seen = new Set<string>(); const dup = new Set<string>();
  for (const n of names) { if (seen.has(n)) dup.add(n); seen.add(n); }
  return [...dup];
}
/** Deterministic problems in one file, given sibling files for
 * import/export cross-checks. Exact, fixable messages only. */
export function deterministicFileProblems(
  file: { path: string; content: string },
  siblings: Array<{ path: string; content: string }>,
): string[] {
  const problems: string[] = [];
  if (!/\.[tj]sx?$/.test(file.path)) return problems;
  const raw = file.content ?? "";
  const code = stripStringsAndComments(raw);
  if (/^(<{7}|={7}|>{7})(\s|$)/m.test(raw))
    problems.push(`${file.path} contains merge conflict markers; remove them and keep the intended code only`);
  // Duplicate top-level definitions (column 0): appends that re-define
  // an existing helper are a classic implementer fail.
  const defs: string[] = [];
  for (const m of code.matchAll(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm)) defs.push(m[1]);
  for (const m of code.matchAll(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/gm)) defs.push(m[1]);
  for (const name of duplicateNames(defs))
    problems.push(`duplicate definition: ${name} is defined more than once at top level in ${file.path}; keep one definition and delete/rename the other`);
  // Duplicate exports are an ESM syntax error.
  const exportNames: string[] = [];
  for (const m of code.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g)) exportNames.push(m[1]);
  for (const m of code.matchAll(/export\s*\{([^}]+)\}/g))
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) exportNames.push(name);
    }
  for (const name of duplicateNames(exportNames))
    problems.push(`duplicate export: ${name} is exported more than once from ${file.path}; export it exactly once`);
  if ((code.match(/export\s+default\b/g) ?? []).length > 1)
    problems.push(`${file.path} has more than one default export; keep exactly one`);
  // Duplicate imported names / duplicate import statements per module.
  const imports = extractImportsWithSource(raw);
  const importedNames = imports.flatMap((i) => [...i.names, ...(i.defaultName ? [i.defaultName] : [])]);
  for (const name of duplicateNames(importedNames))
    problems.push(`duplicate import: ${name} is imported more than once in ${file.path}; import it exactly once`);
  for (const source of duplicateNames(imports.map((i) => i.source)))
    problems.push(`duplicate import statement: ${file.path} imports from "${source}" more than once; merge them into one import statement`);
  // Typo imports: named import that the sibling file does not export.
  const dir = file.path.split("/").slice(0, -1).join("/");
  for (const imp of imports) {
    if (!imp.source.startsWith(".")) continue;
    const base = `${dir}/${imp.source.replace(/^\.\//, "")}`.replace(/\/\.\//g, "/");
    const target = siblings.find((s) => s.path !== file.path &&
      [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].includes(s.path));
    if (!target) continue;
    const exported = extractExportedNames(target.content);
    for (const name of imp.names) {
      if (!exported.includes(name))
        problems.push(`unknown import: ${name} is imported in ${file.path} from "${imp.source}" but ${target.path} does not export it (exports: ${exported.join(", ") || "none"}); use an exact exported name`);
    }
    if (imp.defaultName && !/export\s+default\b/.test(stripStringsAndComments(target.content)))
      problems.push(`unknown default import: ${file.path} default-imports ${imp.defaultName} from "${imp.source}" but ${target.path} has no default export; use a named import`);
  }
  // Duplicate test titles in one file usually mean a copied test block.
  if (/\.test\.[tj]sx?$/.test(file.path) || file.path.startsWith("e2e/")) {
    const titles = [...raw.matchAll(/\b(?:it|test)\s*\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
    for (const title of duplicateNames(titles))
      problems.push(`duplicate test title in ${file.path}: "${title}"; rename or remove the copied test`);
  }
  return problems;
}

// ---- Upgrades 2027-01-02 evening (Abigail: items 1-8 + splitting) ----

/** Implementer context (item 1): relevant excerpt + name list instead of
 * whole files. Small files are shown complete. Large files show imports
 * (head), verbatim windows around focus keywords (issue/plan/fix error),
 * and the tail — capped per file, so a 60KB file no longer costs 60KB of
 * prompt. Windows are verbatim so replace-mode search text copied from
 * them matches exactly; the prompt forbids searching omitted text. */
export const IMPLEMENTER_CONTEXT_CAP = 12000;
export function buildImplementerContext(
  files: Array<{ path: string; content: string | null }>,
  focusText: string,
): string {
  const focus = tokens(focusText);
  return files.map((f) => {
    if (f.content === null) return `--- ${f.path} (new file) ---`;
    const src = f.content;
    if (src.length <= IMPLEMENTER_CONTEXT_CAP)
      return `--- ${f.path} (${src.length} chars, complete) ---\n${src}`;
    const lines = src.split("\n");
    const keep = new Set<number>();
    const addRange = (a: number, b: number) => {
      for (let i = Math.max(0, a); i <= Math.min(lines.length - 1, b); i++) keep.add(i);
    };
    addRange(0, 39); // imports / header
    addRange(lines.length - 30, lines.length - 1); // tail (exports, append point)
    lines.forEach((line, i) => {
      const lt = tokens(line);
      if ([...focus].some((k) => lt.has(k))) addRange(i - 6, i + 6);
    });
    const out: string[] = [];
    let prev = -2; let chars = 0;
    for (const i of [...keep].sort((a, b) => a - b)) {
      if (chars > IMPLEMENTER_CONTEXT_CAP) break;
      if (i > prev + 1) out.push(`... [lines ${prev + 2}-${i} omitted; do not use omitted text as replace search] ...`);
      out.push(lines[i]); chars += lines[i].length + 1; prev = i;
    }
    if (prev < lines.length - 1) out.push(`... [lines ${prev + 2}-${lines.length} omitted] ...`);
    return `--- ${f.path} (${src.length} chars, relevant excerpt only; names list above is complete) ---\n${out.join("\n")}`;
  }).join("\n\n");
}

/** File-selection ranking (item 2): deterministic keyword score over repo
 * paths so intake sees the most relevant files first instead of an
 * alphabetical dump the small model must scan. Stem/dir token matches
 * weigh most; test files rank beside their source. */
export function rankRepoFiles(repoFiles: string[], taskText: string, cap = 200): string[] {
  const task = tokens(taskText);
  const scored = repoFiles.map((path) => {
    const parts = path.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    let score = 0;
    for (const part of parts) {
      if (task.has(part)) score += part.length >= 6 ? 4 : 2;
      if (part.endsWith("s") && task.has(part.slice(0, -1))) score += 3;
    }
    if (isTestFile(path)) score -= 1; // source first, test follows via pairing
    return { path, score };
  });
  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const top = scored.slice(0, cap).map((x) => x.path);
  // Always include test siblings of top sources when they exist.
  const set = new Set(top); const repoSet = new Set(repoFiles);
  for (const path of [...top]) {
    const sibling = path.replace(/\.[tj]sx?$/, ".test.ts");
    if (repoSet.has(sibling)) set.add(sibling);
  }
  return [...set];
}

/** Structured-issue evidence guard (item 2): human/Sia-chosen target
 * files skip intake conversion, so they never got the evidence check.
 * Block only clear dead ends (dead redirect route, generic file for a
 * non-utility task); keyword-overlap stays advisory here because a
 * human may legitimately target a file whose content lacks the task
 * words (e.g. caption helper in recap-studio.ts, #692). */
export function structuredFileProblems(
  taskText: string,
  files: Array<{ path: string; content: string | null }>,
): string[] {
  const problems: string[] = [];
  const keywords = tokens(taskText);
  for (const f of files) {
    if (f.content !== null && isDeadRedirectRoute(f.path, f.content))
      problems.push(`${f.path} is a dead redirect-only route; editing it changes nothing user-visible — choose the file that implements the behaviour`);
    const stem = (f.path.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
    if (GENERIC_FILE_STEMS.has(stem) && !isTestFile(f.path)) {
      const utilityTask = [...keywords].some((k) =>
        ["util", "utility", "helper", "format", "formatter", "common", "shared", "duration", "time"].includes(k));
      if (!utilityTask)
        problems.push(`${f.path} is a generic file; prefer the domain-specific file that implements this behaviour`);
    }
  }
  return problems;
}

/** Task splitting: group target files into chunks of at most 3, keeping
 * a source file with its test sibling in the same chunk (import checks
 * and reviewer context need both). Each chunk is implemented + reviewed
 * separately; completed chunks persist so a dead tick resumes instead of
 * redoing finished work. */
export const MAX_FILES_PER_CHUNK = 3;
export function splitTargetFiles(files: string[]): string[][] {
  const groups: string[][] = [];
  const used = new Set<string>();
  for (const f of files) {
    if (used.has(f)) continue;
    const group = [f]; used.add(f);
    const sibling = isTestFile(f)
      ? files.find((x) => !used.has(x) && x.replace(/\.[tj]sx?$/, "") === f.replace(/\.test\.[tj]sx?$/, ""))
      : files.find((x) => !used.has(x) && x.replace(/\.test\.[tj]sx?$/, "") === f.replace(/\.[tj]sx?$/, "") && isTestFile(x));
    if (sibling) { group.push(sibling); used.add(sibling); }
    groups.push(group);
  }
  const chunks: string[][] = [];
  for (const g of groups) {
    const last = chunks[chunks.length - 1];
    if (last && last.length + g.length <= MAX_FILES_PER_CHUNK) last.push(...g);
    else chunks.push([...g]);
  }
  return chunks.length ? chunks : [[]];
}

/** Constant-time token compare (item 5): length leak only. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** In-memory rate limit decision (item 5). Worker isolates are
 * short-lived, so this is a burst guard, not a hard quota. */
export function rateLimitExceeded(
  hits: Map<string, number[]>, key: string, nowMs: number,
  maxHits = 10, windowMs = 60_000,
): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
  recent.push(nowMs);
  hits.set(key, recent);
  if (hits.size > 1000) hits.clear();
  return recent.length > maxHits;
}
