import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PROTECTED_SUBTITLE_PATHS = Object.freeze([
  "src/routes/subtitle-studio.tsx",
  "src/routes/api.subtitle-jobs.ts",
  "src/routes/api.subtitles.ts",
]);

const SECRET_PATTERNS = [
  { label: "private key block", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: "GitHub token", regex: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { label: "Google API key literal", regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: "OpenAI-style key literal", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { label: "Groq API key literal", regex: /\bgsk_[A-Za-z0-9_-]{20,}\b/ },
];

export function isReadOnlyProtectedSubtitlePath(filePath) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  if (PROTECTED_SUBTITLE_PATHS.includes(normalized)) return true;
  return /^src\/lib\/subtitle/i.test(normalized);
}

function lineNumberAt(content, index) {
  return content.slice(0, index).split("\n").length;
}

/**
 * Performs deterministic, read-only static checks on a single route file.
 */
export function auditRouteSource(filePath, content) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  const readOnlyProtected = isReadOnlyProtectedSubtitlePath(normalized);
  const findings = [];
  const addFinding = ({ severity, priority, category, summary, evidence, recommendation }) => {
    findings.push({
      id: `${normalized}:${category}:${findings.length + 1}`,
      severity,
      priority,
      category,
      file: normalized,
      read_only_protected: readOnlyProtected,
      summary,
      evidence,
      recommendation: readOnlyProtected
        ? `READ-ONLY PROTECTED (do not auto-modify): ${recommendation}`
        : recommendation,
    });
  };

  for (const pattern of SECRET_PATTERNS) {
    const match = content.match(pattern.regex);
    if (match) {
      addFinding({
        severity: "critical",
        priority: 100,
        category: "security",
        summary: `Possible hardcoded ${pattern.label} detected`,
        evidence: `Line ${lineNumberAt(content, match.index ?? 0)} matched ${pattern.label} pattern (value redacted).`,
        recommendation: "Move credentials into server-side environment secrets and rotate the exposed value.",
      });
    }
  }

  const unsafeHtmlMatch = content.match(/dangerouslySetInnerHTML\s*=/);
  if (unsafeHtmlMatch) {
    addFinding({
      severity: "high",
      priority: 85,
      category: "security",
      summary: "Uses dangerouslySetInnerHTML",
      evidence: `Line ${lineNumberAt(content, unsafeHtmlMatch.index ?? 0)}: dangerouslySetInnerHTML=`,
      recommendation: "Replace raw HTML injection with escaped React JSX rendering or verified sanitization.",
    });
  }

  const dialogMatch = content.match(/\bwindow\.(?:alert|confirm|prompt)\s*\(/);
  if (dialogMatch) {
    addFinding({
      severity: "medium",
      priority: 60,
      category: "accessibility",
      summary: "Uses blocking native browser dialog",
      evidence: `Line ${lineNumberAt(content, dialogMatch.index ?? 0)}: ${dialogMatch[0].trim()}`,
      recommendation: "Replace native browser dialogs with inline status banners or accessible modal components.",
    });
  }

  const videoTagRegex = /<video\b[^>]*>/g;
  let videoMatch;
  while ((videoMatch = videoTagRegex.exec(content)) !== null) {
    const windowStart = Math.max(0, videoMatch.index - 260);
    const windowEnd = Math.min(content.length, videoMatch.index + videoMatch[0].length + 120);
    const snippet = content.slice(windowStart, windowEnd);
    const hasAspect16x9 = /\baspect-video\b|\baspect-\[16\/9\]/.test(snippet);
    const hasBadCrop = /\baspect-\[9\/16\]/.test(snippet) || (/\bobject-cover\b/.test(videoMatch[0]) && !/\bobject-contain\b/.test(videoMatch[0]));
    if (!hasAspect16x9 || hasBadCrop) {
      addFinding({
        severity: "medium",
        priority: 70,
        category: "media_compliance",
        summary: "Video preview may violate 16:9 aspect-video + object-contain convention",
        evidence: `Line ${lineNumberAt(content, videoMatch.index)}: ${videoMatch[0].replace(/\s+/g, " ").slice(0, 120)}`,
        recommendation: "Keep gameplay video previews 16:9 using aspect-video and object-contain without cropping.",
      });
    }
  }

  const isApiRoute = /\/api\.[^/]+\.tsx?$/.test(normalized);
  if (isApiRoute && !/Cache-Control|no-store/i.test(content)) {
    addFinding({
      severity: "low",
      priority: 40,
      category: "reliability",
      summary: "API route does not explicitly set Cache-Control headers",
      evidence: `${normalized} has no Cache-Control / no-store marker.`,
      recommendation: "Consider setting Cache-Control: no-store for user-scoped or dynamic API responses.",
    });
  }

  if (!isApiRoute && /\/(?:routes\/)(?!__root|README)/.test(normalized)) {
    const hasSemanticHeading = /<h1\b|<h2\b|role=["']heading["']/i.test(content);
    if (!hasSemanticHeading) {
      addFinding({
        severity: "low",
        priority: 30,
        category: "accessibility",
        summary: "Page route is missing an explicit semantic heading element (h1/h2)",
        evidence: `${normalized} contains no <h1> or <h2> tag.`,
        recommendation: "Add a clear semantic heading for screen readers and mobile/desktop scanability.",
      });
    }
  }

  return {
    file: normalized,
    isApiRoute,
    read_only_protected: readOnlyProtected,
    findings,
  };
}

/**
 * Audits all non-test route files under src/routes in strict read-only mode.
 */
export async function runStaticAppAudit(cwd = process.cwd()) {
  const routesDir = path.join(cwd, "src", "routes");
  let entries = [];
  try {
    entries = await fs.readdir(routesDir, { withFileTypes: true });
  } catch {
    return {
      auditedAt: new Date().toISOString(),
      mode: "read-only-static",
      providerRequired: false,
      routesScanned: 0,
      protectedRoutes: [],
      findings: [],
      severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      error: "src/routes directory was not found.",
    };
  }

  const routeFiles = entries
    .filter((entry) => entry.isFile() && /\.(?:tsx?|jsx?)$/.test(entry.name) && !/\.test\./.test(entry.name))
    .map((entry) => path.posix.join("src/routes", entry.name))
    .sort();

  const allFindings = [];
  const protectedRoutes = [];
  for (const relPath of routeFiles) {
    const content = await fs.readFile(path.join(cwd, relPath), "utf8");
    const result = auditRouteSource(relPath, content);
    if (result.read_only_protected) protectedRoutes.push(relPath);
    allFindings.push(...result.findings);
  }

  allFindings.sort((a, b) => b.priority - a.priority || a.file.localeCompare(b.file));
  const severityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of allFindings) {
    if (finding.severity in severityCounts) severityCounts[finding.severity] += 1;
  }

  return {
    auditedAt: new Date().toISOString(),
    mode: "read-only-static",
    providerRequired: false,
    routesScanned: routeFiles.length,
    protectedRoutes,
    findings: allFindings,
    severityCounts,
  };
}

async function runCli() {
  const report = await runStaticAppAudit(process.cwd());
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.severityCounts.critical > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
