import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { isAllowedAgentPath } from "./agent-file-policy.mjs";
import { scanAddedLines, scanSourceFiles } from "./agent-security-scan.mjs";
import { isReadOnlyProtectedSubtitlePath, runStaticAppAudit } from "./app-route-audit.mjs";
import {
  createFailureFollowupTask,
  evaluateAcceptanceMatrix,
  evaluateProjectGoalCompletion,
} from "./autonomous-qa-release.mjs";

const DEFAULT_MAX_FILES_PER_TASK = 5;
const DEFAULT_MAX_REVIEW_FILES = 12;
const DEFAULT_MAX_CONTEXT_CHARS = 32000;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "make",
  "need", "want", "please", "build", "create", "update", "fix", "add", "app",
  "code", "file", "files", "page", "feature", "task", "should", "will", "can",
  "all", "more", "better", "like", "autonomous", "team", "agent", "using", "use",
  "studio", "improve", "speed", "reliability", "local", "mobile", "layout",
]);

const DOMAIN_HINTS = Object.freeze([
  {
    id: "voiceover",
    label: "Voice Over Studio",
    keywords: /\b(voice|voiceover|tts|audio|mic|microphone|wav|pcm|speech|narrat|export)\b|အသံ|ဗွိုက်/i,
    pathPattern: /(?:voiceover|voice-over|audio)/i,
    defaultRisk: "low",
  },
  {
    id: "subtitle",
    label: "Subtitle Studio (Read-Only Protected)",
    keywords: /\b(subtitle|captions?|srt|vtt|transcript|video|cover|16:9)\b|စာတန်း|ဗီဒီယို/i,
    pathPattern: /(?:subtitle|caption)/i,
    defaultRisk: "high",
    readOnlyProtected: true,
  },
  {
    id: "creator",
    label: "Gaming Creator Studio",
    keywords: /\b(idea|ideas|script|scripts|hashtag|hook|creator|content|growth)\b|အကြံဉာဏ်|ဇာတ်ညွှန်း/i,
    pathPattern: /(?:ideas|growth|captions|services\.ts|ai\.functions)/i,
    defaultRisk: "low",
  },
  {
    id: "encyclopedia",
    label: "Hero Encyclopedia",
    keywords: /\b(hero|heroes|encyclopedia|lore|character|mlbb|dota|lol|aov)\b|ဟီးရိုး/i,
    pathPattern: /(?:encyclopedia|hero)/i,
    defaultRisk: "low",
  },
  {
    id: "memory",
    label: "AI Learning Memory",
    keywords: /\b(memory|learning|embedding|semantic|history)\b|မှတ်ဉာဏ်/i,
    pathPattern: /(?:memory|learning)/i,
    defaultRisk: "medium",
  },
  {
    id: "dashboard",
    label: "Dashboard & Agent Team",
    keywords: /\b(home|dashboard|agent|queue|task|workflow|planner|autonom|release|qa|audit|mobile|ui|layout|accessibility)\b|အေဂျင့်|စစ်ဆေး/i,
    pathPattern: /(?:routes\/index\.tsx|agent-team-local|api\.agent-tasks|\.github\/agents\/autonomous-|\.github\/agents\/app-route-audit)/i,
    defaultRisk: "low",
  },
]);

const PROTECTED_DOMAIN_PATTERN = /\b(auth|authentication|password|secret|api[ _-]?key|token|supabase|migration|sql|database|rls|cloudflare|wrangler|deploy|billing|payment|workflow)\b/i;

function normalizeRelPath(filePath) {
  return String(filePath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function slugify(input, maxLen = 36) {
  return String(input || "goal")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen) || "goal";
}

function shortHash(input) {
  return createHash("sha256").update(String(input || "")).digest("hex").slice(0, 8);
}

/**
 * Extracts normalized search terms from an English or Burmese task goal.
 */
export function extractGoalTokens(goal) {
  const text = String(goal || "");
  const ascii = text
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  const matchedDomains = DOMAIN_HINTS
    .filter((domain) => domain.keywords.test(text))
    .map((domain) => domain.id);
  return {
    tokens: [...new Set(ascii)].slice(0, 24),
    matchedDomains,
    touchesProtectedDomain: PROTECTED_DOMAIN_PATTERN.test(text),
  };
}

function isTestFile(filePath) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(filePath);
}

function siblingTestCandidates(filePath, trackedSet) {
  const normalized = normalizeRelPath(filePath);
  const dot = normalized.lastIndexOf(".");
  if (dot <= 0) return [];
  const base = normalized.slice(0, dot);
  const ext = normalized.slice(dot);
  const candidates = [
    `${base}.test${ext}`,
    `${base}.test.ts`,
    `${base}.test.tsx`,
    `${base}.test.mjs`,
    `${base}.spec${ext}`,
  ];
  return [...new Set(candidates)].filter((candidate) => candidate !== normalized && trackedSet.has(candidate));
}

/**
 * Scores and ranks tracked repository files for a plain-language goal,
 * automatically pairing sibling test files and isolating protected paths.
 */
export function discoverWorkspaceContext(goal, trackedFiles = [], { maxFiles = 12 } = {}) {
  const normalizedTracked = [...new Set(
    (Array.isArray(trackedFiles) ? trackedFiles : []).map(normalizeRelPath).filter(Boolean),
  )];
  const trackedSet = new Set(normalizedTracked);
  const { tokens, matchedDomains, touchesProtectedDomain } = extractGoalTokens(goal);
  const activeDomains = DOMAIN_HINTS.filter((domain) => matchedDomains.includes(domain.id));
  const fallbackDomains = activeDomains.length > 0
    ? activeDomains
    : DOMAIN_HINTS.filter((domain) => domain.id === "dashboard");

  const scored = [];
  const protectedMatches = [];

  for (const file of normalizedTracked) {
    const lower = file.toLowerCase();
    const baseName = path.posix.basename(lower);
    let score = 0;

    for (const token of tokens) {
      if (lower === token) score += 14;
      else if (baseName.includes(token)) score += 6;
      else if (lower.includes(token)) score += 3;
    }

    for (const domain of fallbackDomains) {
      if (domain.pathPattern.test(file)) {
        score += domain.readOnlyProtected ? 10 : 8;
      }
    }

    if (score <= 0) continue;

    if (isReadOnlyProtectedSubtitlePath(file)) {
      protectedMatches.push({ file, reason: "subtitle_studio_read_only", score });
      continue;
    }

    if (!isAllowedAgentPath(file)) {
      protectedMatches.push({ file, reason: "policy_protected", score });
      continue;
    }

    if (isTestFile(file)) score -= 1;
    scored.push({ file, score });
  }

  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  protectedMatches.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));

  const primaryFiles = [];
  const reviewFiles = [];
  const addReview = (candidate) => {
    if (reviewFiles.length < maxFiles && !reviewFiles.includes(candidate)) {
      reviewFiles.push(candidate);
    }
  };

  for (const entry of scored) {
    if (primaryFiles.length >= Math.min(maxFiles, 8)) break;
    if (!isTestFile(entry.file)) {
      primaryFiles.push(entry.file);
    }
    addReview(entry.file);
    for (const testFile of siblingTestCandidates(entry.file, trackedSet)) {
      if (isAllowedAgentPath(testFile) && !isReadOnlyProtectedSubtitlePath(testFile)) {
        addReview(testFile);
      }
    }
  }

  if (primaryFiles.length === 0) {
    for (const entry of scored.slice(0, Math.min(maxFiles, 5))) {
      primaryFiles.push(entry.file);
      addReview(entry.file);
    }
  }

  const readOnlyProtected =
    matchedDomains.includes("subtitle") ||
    protectedMatches.some((item) => item.reason === "subtitle_studio_read_only" && item.score >= 10);
  const hasPolicyProtected = protectedMatches.some((item) => item.reason === "policy_protected" && item.score >= 10);

  return {
    goal: String(goal || "").trim(),
    tokens,
    matchedDomains: fallbackDomains.map((domain) => domain.id),
    primaryFiles,
    reviewFiles,
    protectedMatches: protectedMatches.slice(0, 8),
    readOnlyProtected,
    requiresOwnerReview: readOnlyProtected || hasPolicyProtected || touchesProtectedDomain,
  };
}

/**
 * Extracts direct relative and alias imports so context packets stay complete
 * on tight free-tier token budgets.
 */
export function extractLocalImports(filePath, content, trackedSet) {
  const results = new Set();
  const text = String(content || "");
  const importRegex = /(?:from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\))/g;
  const dir = path.posix.dirname(normalizeRelPath(filePath));
  const extensions = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.tsx"];

  let match;
  while ((match = importRegex.exec(text)) !== null) {
    const spec = match[1] || match[2] || "";
    let base = null;
    if (spec.startsWith("@/")) {
      base = path.posix.normalize("src/" + spec.slice(2));
    } else if (spec.startsWith("./") || spec.startsWith("../")) {
      base = path.posix.normalize(path.posix.join(dir, spec));
    }
    if (!base) continue;
    for (const ext of extensions) {
      const candidate = base + ext;
      if (trackedSet.has(candidate)) {
        results.add(candidate);
        break;
      }
    }
  }
  return [...results];
}

/**
 * Deterministically classifies a failure log so the agent applies the right
 * recovery strategy without burning attempt budget on quota waits.
 */
export function classifyValidationFailure(
  errorOutput,
  {
    changedFiles = [],
    attemptCount = 0,
    maxAttempts = 3,
  } = {},
) {
  const text = String(errorOutput || "");
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const files = Array.isArray(changedFiles) ? changedFiles.map(normalizeRelPath) : [];

  const firstMatch = (regex) => lines.find((line) => regex.test(line)) || lines[0] || "Unknown failure";

  if (files.some((file) => isReadOnlyProtectedSubtitlePath(file))) {
    const bad = files.filter((file) => isReadOnlyProtectedSubtitlePath(file));
    return {
      kind: "protected_path",
      retryable: false,
      consumesAttempt: false,
      nextAction: "escalate_owner",
      hint: "Revert edits to read-only protected Subtitle Studio files and report findings instead.",
      extractedErrorLine: `Read-only protected path touched: ${bad.join(", ")}`,
      targetFiles: bad,
    };
  }

  if (files.some((file) => !isAllowedAgentPath(file))) {
    const bad = files.filter((file) => !isAllowedAgentPath(file));
    return {
      kind: "protected_path",
      retryable: false,
      consumesAttempt: false,
      nextAction: "escalate_owner",
      hint: "Changes touched protected workflow, auth, database, or manifest paths; owner review required.",
      extractedErrorLine: `Protected path outside agent policy: ${bad.join(", ")}`,
      targetFiles: bad,
    };
  }

  if (/\b(?:RESOURCE_EXHAUSTED|quota|rate[ _-]?limit|too many requests|429|daily limit|monthly limit)\b/i.test(text)) {
    return {
      kind: "quota",
      retryable: true,
      consumesAttempt: false,
      nextAction: "wait_quota_resume",
      hint: "Free-tier quota exhausted; checkpoint queue state and resume automatically without burning an attempt.",
      extractedErrorLine: firstMatch(/RESOURCE_EXHAUSTED|quota|rate[ _-]?limit|429|limit/i),
      targetFiles: files,
    };
  }

  if (/\b(?:secret|private key|AIza[0-9A-Za-z_-]+|gh[pousr]_[A-Za-z0-9_]+|gsk_[A-Za-z0-9_]+|dangerouslySetInnerHTML|security scan failed|gate["']?\s*:\s*["']?BLOCK)\b/i.test(text)) {
    return {
      kind: "security",
      retryable: false,
      consumesAttempt: true,
      nextAction: "escalate_owner",
      hint: "Deterministic security gate blocked the diff; do not retry blindly—escalate for review.",
      extractedErrorLine: firstMatch(/secret|private key|dangerouslySetInnerHTML|security|BLOCK/i),
      targetFiles: files,
    };
  }

  const nextAttempt = Math.max(0, Math.floor(Number(attemptCount) || 0)) + 1;
  const exhausted = nextAttempt >= Math.max(1, Math.floor(Number(maxAttempts) || 3));

  const patterns = [
    {
      kind: "patch_apply",
      regex: /(?:git apply|corrupt patch|patch failed|hunk #\d+ failed|malformed patch)/i,
      hint: "Regenerate a clean unified diff with exact context lines and a trailing newline.",
    },
    {
      kind: "syntax",
      regex: /(?:SyntaxError|Unexpected token|Unterminated string|Unexpected end of input)/i,
      hint: "Check brackets, quotes, commas, and JSX closing tags near the reported line.",
    },
    {
      kind: "type",
      regex: /(?:error TS\d{4}|is not assignable to|Property '[^']+' does not exist on type)/i,
      hint: "Align TypeScript types, return shapes, and null checks with the referenced module.",
    },
    {
      kind: "import",
      regex: /(?:Cannot find module|ENOENT|does not provide an export named|ERR_MODULE_NOT_FOUND)/i,
      hint: "Verify exact tracked file paths and exported symbol names before re-patching.",
    },
    {
      kind: "test",
      regex: /(?:AssertionError|\bFAIL\b|ERR_ASSERTION|expected .+ to (?:equal|match|be)|Test Files\s+\d+ failed)/i,
      hint: "Inspect the failing assertion and fix logic without weakening or deleting the test.",
    },
  ];

  for (const entry of patterns) {
    if (entry.regex.test(text)) {
      return {
        kind: entry.kind,
        retryable: !exhausted,
        consumesAttempt: true,
        nextAction: exhausted ? "escalate_owner" : "repair_patch",
        hint: entry.hint,
        extractedErrorLine: firstMatch(entry.regex),
        targetFiles: files,
      };
    }
  }

  return {
    kind: "runtime",
    retryable: !exhausted,
    consumesAttempt: true,
    nextAction: exhausted ? "escalate_owner" : "repair_patch",
    hint: "Inspect the stack trace and apply a minimal bounded fix inside the approved file list.",
    extractedErrorLine: lines[0] || "Runtime error",
    targetFiles: files,
  };
}

/**
 * Splits a natural-language product goal into dependency-ordered, bounded
 * (<= 5 files) tasks with valid AGENT_TASK_CONTRACT blocks.
 */
export function decomposeGoalIntoTasks(
  goal,
  trackedFiles = [],
  {
    existingTasks = [],
    maxFilesPerTask = DEFAULT_MAX_FILES_PER_TASK,
    nowIso = new Date().toISOString(),
  } = {},
) {
  const cleanedGoal = String(goal || "").trim().replace(/\s+/g, " ");
  if (cleanedGoal.length < 10) {
    throw new Error("Goal description must be at least 10 characters.");
  }

  const limit = Math.max(1, Math.min(DEFAULT_MAX_FILES_PER_TASK, Math.floor(Number(maxFilesPerTask) || DEFAULT_MAX_FILES_PER_TASK)));
  const discovery = discoverWorkspaceContext(cleanedGoal, trackedFiles, { maxFiles: DEFAULT_MAX_REVIEW_FILES });
  const existingIds = new Set(
    (Array.isArray(existingTasks) ? existingTasks : [])
      .map((task) => String(task?.id || "").trim())
      .filter(Boolean),
  );
  const slug = slugify(cleanedGoal, 28);
  const digest = shortHash(cleanedGoal);

  const uniqueTaskId = (prefix) => {
    let candidate = `${prefix}-${slug}-${digest}`.slice(0, 64);
    let counter = 2;
    while (existingIds.has(candidate)) {
      candidate = `${prefix}-${slug}-${digest}-${counter}`.slice(0, 64);
      counter += 1;
    }
    existingIds.add(candidate);
    return candidate;
  };

  const editableFiles = discovery.primaryFiles.filter(
    (file) => isAllowedAgentPath(file) && !isReadOnlyProtectedSubtitlePath(file),
  );
  const batches = [];
  for (let i = 0; i < editableFiles.length; i += limit) {
    batches.push(editableFiles.slice(i, i + limit));
  }
  if (batches.length === 0) {
    batches.push([]);
  }

  const tasks = [];
  const implIds = [];

  if (discovery.readOnlyProtected) {
    const auditId = uniqueTaskId("audit");
    tasks.push({
      id: auditId,
      title: `Read-only audit for protected Subtitle Studio scope`,
      description: `Inspect Subtitle Studio context for "${cleanedGoal.slice(0, 180)}" without modifying protected files.`,
      status: "blocked",
      priority: 90,
      dependencies: [],
      files_to_change: [],
      review_files: discovery.protectedMatches.map((item) => item.file).slice(0, DEFAULT_MAX_REVIEW_FILES),
      risk: "high",
      read_only_protected: true,
      requires_owner_review: true,
      acceptance_criteria: [
        "No read-only protected Subtitle Studio files are modified.",
        "Findings and recommended next steps are recorded for owner review.",
      ],
      definition_of_done: [
        "Read-only route audit report is generated.",
        "Owner approves any protected file edits before execution.",
      ],
      contract: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    return { goal: cleanedGoal, discovery, tasks };
  }

  for (let idx = 0; idx < batches.length; idx += 1) {
    const batch = batches[idx];
    const taskId = uniqueTaskId(batches.length > 1 ? `step-${idx + 1}` : "implement");
    const deps = idx > 0 ? [implIds[idx - 1]] : [];
    const risk = discovery.requiresOwnerReview ? "high" : batch.length > 3 ? "medium" : "low";
    const reviewFiles = [
      ...new Set([...batch, ...discovery.reviewFiles]),
    ].slice(0, DEFAULT_MAX_REVIEW_FILES);
    const issueTitle = `[Agent Goal] ${cleanedGoal.slice(0, 72)}${batches.length > 1 ? ` (${idx + 1}/${batches.length})` : ""}`;
    const goalText = cleanedGoal.slice(0, 500);
    const acceptanceCriteria = [
      `Requested outcome for "${cleanedGoal.slice(0, 90)}" is implemented cleanly.`,
      `Edits remain bounded to ${batch.length || "approved"} non-protected file(s).`,
      "No secrets, hardcoded tokens, or unsafe HTML injection are introduced.",
      "Relevant unit tests, build, and type-check pass without regressions.",
    ];
    const rationale = batch.length > 0
      ? `Scoped autonomously via workspace discovery across ${batch.join(", ")} with sibling tests attached.`
      : "No directly matched editable files; requires owner clarification or contract paths before code generation.";

    const contract = batch.length > 0 ? {
      schema_version: 1,
      issue_number: 0,
      issue_title: issueTitle,
      goal: goalText,
      files_to_change: batch,
      review_files: reviewFiles.filter((file) => batch.includes(file) || isAllowedAgentPath(file)).slice(0, DEFAULT_MAX_REVIEW_FILES),
      acceptance_criteria: acceptanceCriteria,
      risk,
      architecture_rationale: rationale,
    } : null;

    tasks.push({
      id: taskId,
      title: issueTitle,
      description: goalText,
      status: risk === "high" || batch.length === 0 ? "blocked" : "queued",
      priority: 85 - idx * 5,
      dependencies: deps,
      files_to_change: batch,
      review_files: reviewFiles,
      risk,
      read_only_protected: false,
      requires_owner_review: risk === "high" || batch.length === 0,
      acceptance_criteria: acceptanceCriteria,
      definition_of_done: [
        "Build, TypeScript type-check, and targeted Vitest/Node tests pass.",
        "Deterministic security scan reports PASS.",
        "PR is ready for owner review and Cloudflare /health matches the deployed commit SHA.",
      ],
      contract,
      created_at: nowIso,
      updated_at: nowIso,
    });
    implIds.push(taskId);
  }

  if (implIds.length > 0 && !discovery.requiresOwnerReview) {
    const verifyId = uniqueTaskId("verify");
    const verifyFiles = discovery.reviewFiles
      .filter((file) => isAllowedAgentPath(file) && !isReadOnlyProtectedSubtitlePath(file))
      .slice(0, DEFAULT_MAX_REVIEW_FILES);
    tasks.push({
      id: verifyId,
      title: `[Agent Verify] QA, security & health gate for ${cleanedGoal.slice(0, 52)}`,
      description: `Run deterministic QA acceptance matrix, security scan, route audit, and release readiness gate for: ${cleanedGoal.slice(0, 240)}`,
      status: "queued",
      priority: 60,
      dependencies: [...implIds],
      files_to_change: [],
      review_files: verifyFiles,
      risk: "low",
      read_only_protected: false,
      requires_owner_review: false,
      acceptance_criteria: [
        "Every acceptance criterion maps to verified passing test evidence.",
        "Deterministic security scan and read-only route audit report 0 critical/high blockers.",
        "Release readiness waits for live GitHub Actions and Cloudflare /health verification.",
      ],
      definition_of_done: [
        "autonomous-qa-release acceptance matrix passes.",
        "No unverified completion claim is recorded.",
      ],
      contract: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  return { goal: cleanedGoal, discovery, tasks };
}

/**
 * Runs a single fail-closed verification gate combining path policy,
 * read-only Subtitle Studio protection, deterministic security scanning,
 * and acceptance-criteria evidence verification.
 */
export function runAutonomousVerificationGate({
  changedFiles = [],
  diffText = "",
  sourceFiles = [],
  acceptanceCriteria = [],
  testResults = [],
} = {}) {
  const normalizedChanged = [...new Set((Array.isArray(changedFiles) ? changedFiles : []).map(normalizeRelPath).filter(Boolean))];
  const policyViolations = [];

  for (const file of normalizedChanged) {
    if (isReadOnlyProtectedSubtitlePath(file)) {
      policyViolations.push({ file, reason: "read_only_protected_subtitle_studio" });
    } else if (!isAllowedAgentPath(file)) {
      policyViolations.push({ file, reason: "outside_allowed_agent_policy" });
    }
  }

  const securityReport = diffText
    ? scanAddedLines(diffText)
    : sourceFiles.length > 0
      ? scanSourceFiles(sourceFiles)
      : { schema_version: 1, gate: "PASS", findings: [] };

  const acceptanceMatrix = acceptanceCriteria.length > 0
    ? evaluateAcceptanceMatrix({ acceptanceCriteria, testResults })
    : {
        passed: false,
        total: 0,
        verifiedCount: 0,
        missingCount: 0,
        failedCount: 0,
        reason: "No acceptance criteria supplied to autonomous verification gate.",
        items: [],
      };

  const passed =
    policyViolations.length === 0 &&
    securityReport.gate === "PASS" &&
    acceptanceMatrix.passed === true;

  const blockers = [];
  if (policyViolations.length > 0) {
    blockers.push(`Policy violation(s): ${policyViolations.map((v) => `${v.file} (${v.reason})`).join(", ")}.`);
  }
  if (securityReport.gate !== "PASS") {
    blockers.push(`Security gate BLOCK (${securityReport.findings.length} finding(s)).`);
  }
  if (!acceptanceMatrix.passed) {
    blockers.push(acceptanceMatrix.reason);
  }

  return {
    passed,
    gate: passed ? "PASS" : "BLOCK",
    policyViolations,
    securityReport,
    acceptanceMatrix,
    blockers,
  };
}

/**
 * Builds a bounded, token-aware context packet for free-tier workers by reading
 * target files, direct local imports, and sibling tests without blind mid-file drops.
 */
export async function buildSmartContextPacket(goal, cwd = process.cwd(), trackedFiles = [], { maxChars = DEFAULT_MAX_CONTEXT_CHARS } = {}) {
  const discovery = discoverWorkspaceContext(goal, trackedFiles);
  const trackedSet = new Set(trackedFiles.map(normalizeRelPath));
  const candidateQueue = [...new Set([...discovery.primaryFiles, ...discovery.reviewFiles])];
  const seen = new Set();
  const files = [];
  let usedChars = 0;

  while (candidateQueue.length > 0 && usedChars < maxChars) {
    const relPath = candidateQueue.shift();
    if (!relPath || seen.has(relPath) || isReadOnlyProtectedSubtitlePath(relPath)) continue;
    seen.add(relPath);
    try {
      const content = await fs.readFile(path.join(cwd, relPath), "utf8");
      const remaining = maxChars - usedChars;
      if (remaining < 200) break;
      const truncated = content.length > remaining;
      const snippet = truncated ? content.slice(0, remaining) + "\n/* ...truncated for free-tier context budget... */" : content;
      files.push({ path: relPath, chars: snippet.length, truncated, content: snippet });
      usedChars += snippet.length;
      if (files.length <= 4) {
        for (const dep of extractLocalImports(relPath, content, trackedSet).slice(0, 4)) {
          if (!seen.has(dep) && isAllowedAgentPath(dep)) candidateQueue.push(dep);
        }
      }
    } catch {
      // Skip unreadable files without failing discovery.
    }
  }

  return { discovery, totalChars: usedChars, maxChars, files };
}

async function listRepoFiles(cwd) {
  const skipped = new Set(["node_modules", ".git", ".output", "dist", ".vinxi", ".tanstack", ".wrangler"]);
  const collected = [];
  async function walk(relDir) {
    const fullDir = relDir ? path.join(cwd, relDir) : cwd;
    const entries = await fs.readdir(fullDir, { withFileTypes: true });
    for (const entry of entries) {
      if (skipped.has(entry.name)) continue;
      const relPath = relDir ? path.posix.join(relDir, entry.name) : entry.name;
      if (entry.isDirectory()) {
        await walk(relPath);
      } else if (entry.isFile()) {
        collected.push(relPath);
      }
    }
  }
  await walk("");
  return collected.sort();
}

/**
 * Executes a single autonomous cycle in strict provider-free mode.
 */
export async function runAutonomousCycle({
  mode = "cycle",
  goal = "",
  cwd = process.cwd(),
  failureLog = "",
  attemptCount = 0,
  maxAttempts = 3,
} = {}) {
  const trackedFiles = await listRepoFiles(cwd);
  const queueRaw = await fs.readFile(path.join(cwd, ".github", "agents", "tasks.json"), "utf8").catch(() => '{"tasks":[]}');
  const queue = JSON.parse(queueRaw);
  const audit = await runStaticAppAudit(cwd);
  const goalGate = evaluateProjectGoalCompletion({ queue });

  if (mode === "plan") {
    const plan = decomposeGoalIntoTasks(goal, trackedFiles, { existingTasks: queue.tasks });
    return {
      mode,
      providerRequired: false,
      goal: plan.goal,
      discovery: plan.discovery,
      plannedTasks: plan.tasks,
      goalGate,
    };
  }

  if (mode === "diagnose") {
    const classification = classifyValidationFailure(failureLog, { attemptCount, maxAttempts });
    const followup = createFailureFollowupTask({
      stage: "qa",
      taskId: goal ? slugify(goal) : "active-task",
      errorSummary: classification.extractedErrorLine,
      affectedFiles: classification.targetFiles,
      failureKind: classification.kind === "quota" ? "quota" : classification.kind === "security" || classification.kind === "protected_path" ? "security" : "runtime",
      attemptCount,
      maxAttempts,
    });
    return {
      mode,
      providerRequired: false,
      classification,
      followupTask: followup,
    };
  }

  const readyQueueTasks = (Array.isArray(queue.tasks) ? queue.tasks : [])
    .filter((task) => task?.status === "queued")
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));

  const nextAction = audit.severityCounts.critical > 0
    ? { type: "security_blocker", detail: "Resolve critical route-audit finding before claiming new work." }
    : readyQueueTasks.length > 0
      ? { type: "claim_queue_task", taskId: readyQueueTasks[0].id, title: readyQueueTasks[0].title }
      : goalGate.goalCompleted
        ? { type: "goal_complete", detail: "All queue tasks, evidence, and health checks verified." }
        : { type: "await_evidence", detail: goalGate.blockers[0] || "Awaiting live release/health evidence." };

  return {
    mode,
    providerRequired: false,
    trackedFileCount: trackedFiles.length,
    auditSummary: {
      routesScanned: audit.routesScanned,
      protectedRoutes: audit.protectedRoutes,
      severityCounts: audit.severityCounts,
    },
    queueSummary: {
      totalTasks: Array.isArray(queue.tasks) ? queue.tasks.length : 0,
      completedTasks: Array.isArray(queue.tasks) ? queue.tasks.filter((t) => t?.status === "completed").length : 0,
      queuedTasks: readyQueueTasks.length,
      blockedTasks: Array.isArray(queue.tasks) ? queue.tasks.filter((t) => t?.status === "blocked").length : 0,
    },
    goalGate,
    nextAction,
  };
}

function parseCliArgs(argv) {
  const args = { mode: "cycle", goal: "", failureLog: "", attemptCount: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--mode" && argv[i + 1]) args.mode = argv[++i];
    else if (token === "--goal" && argv[i + 1]) args.goal = argv[++i];
    else if (token === "--failure" && argv[i + 1]) args.failureLog = argv[++i];
    else if (token === "--attempt" && argv[i + 1]) args.attemptCount = Number(argv[++i]) || 0;
  }
  return args;
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  const report = await runAutonomousCycle({ ...args, cwd: process.cwd() });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
