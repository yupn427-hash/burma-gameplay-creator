import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SECRET_PATTERNS = [
  { severity: "critical", name: "Private key material", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { severity: "critical", name: "GitHub token literal", pattern: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { severity: "critical", name: "Google API key literal", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { severity: "critical", name: "AWS access key literal", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { severity: "critical", name: "OpenAI-style secret literal", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { severity: "critical", name: "Groq API key literal", pattern: /\bgsk_[A-Za-z0-9_-]{20,}\b/ },
  {
    severity: "high",
    name: "Credential assigned as a literal",
    pattern: /\b(?:api[_-]?key|secret|token|password|service[_-]?role[_-]?key)\b\s*[:=]\s*["'][^"']{16,}["']/i,
  },
];

const DANGEROUS_PATTERNS = [
  { severity: "high", name: "Dynamic code evaluation", pattern: /\beval\s*\(/ },
  { severity: "high", name: "Dynamic Function constructor", pattern: /\bnew\s+Function\s*\(/ },
  { severity: "high", name: "Unsafe HTML injection", pattern: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|document\.write\s*\()/ },
  { severity: "high", name: "Shell command execution", pattern: /\b(?:execSync|exec)\s*\(/ },
  { severity: "medium", name: "SQL template interpolation requires manual review", pattern: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*\$\{/i },
  { severity: "high", name: "JavaScript URL in executable or static content", pattern: /javascript\s*:/i },
  { severity: "high", name: "SVG foreignObject element", pattern: /<\s*foreignObject\b/i },
  { severity: "medium", name: "Inline script element in static markup", pattern: /<\s*script\b/i },
  { severity: "high", name: "External XML entity declaration", pattern: /<!ENTITY\s+[^>]+(?:SYSTEM|PUBLIC)\s+["']/i },
];

function sourceExtension(path) {
  return /\.(?:[cm]?[jt]sx?|[cm]?js|json|css|md|ya?ml|html|svg|xml|txt|sh)$/i.test(path);
}

function workflowSource(path) {
  return /^\.github\/(?:workflows|actions)\//i.test(path);
}

function shellSource(path) {
  return /\.sh$/i.test(path);
}

const WORKFLOW_PATTERNS = [
  { severity: "high", name: "Broad workflow write permissions", pattern: /^\s*permissions:\s*write-all\s*$/i },
  { severity: "high", name: "Privileged pull_request_target trigger", pattern: /^\s*pull_request_target\s*:/i },
  { severity: "high", name: "Unpinned remote workflow action", pattern: /^\s*uses:\s*[^/\s]+\/[^@\s]+@(?:main|master|latest)\s*$/i },
  { severity: "high", name: "Remote shell script execution", pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sh|bash)\b/i },
];

function executableSource(path) {
  return /\.(?:[cm]?[jt]sx?|[cm]?js|json|css|ya?ml|html|svg|xml)$/i.test(path);
}

function inlineEventHandlerRule(path) {
  const markup = /\.(?:html|svg|xml)$/i.test(path);
  const jsx = /\.(?:jsx|tsx)$/i.test(path);
  if (!markup && !jsx) return null;
  return {
    severity: "high",
    name: "Inline HTML or SVG event handler",
    // HTML/SVG/XML attributes are case-insensitive. In JSX, only lowercase
    // DOM-style attributes are suspicious; React camelCase handlers such as
    // onClick={handler} are normal framework props and must not block CI.
    pattern: markup
      ? /\bon(?:load|error|click|mouseover|focus|blur|submit)\s*=/i
      : /\bon(?:load|error|click|mouseover|focus|blur|submit)\s*=/,
  };
}

const SHELL_PATTERNS = [
  { severity: "high", name: "Remote installer piped to shell", pattern: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sh|bash)\b/i },
  { severity: "critical", name: "Destructive root filesystem command", pattern: /\brm\s+-rf\s+\/(?:\s|$)/i },
  { severity: "high", name: "World-writable permission assignment", pattern: /\bchmod\s+(?:-R\s+)?777\b/i },
];

export function scanAddedLines(unifiedDiff) {
  if (typeof unifiedDiff !== "string") throw new Error("Security scan input must be a unified diff string.");
  const findings = [];
  let file = "";
  let lineNumber = 0;
  for (const line of unifiedDiff.split("\n")) {
    if (line.startsWith("+++ b/")) {
      file = line.slice(6);
      continue;
    }
    if (line.startsWith("@@")) {
      const match = line.match(/\+(\d+)/);
      lineNumber = match ? Number(match[1]) : 0;
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const added = line.slice(1);
      if (sourceExtension(file)) {
        const knownSecretMatch = SECRET_PATTERNS.some((item) => item.name !== "Credential assigned as a literal" && item.pattern.test(added));
        const inlineEventRule = inlineEventHandlerRule(file);
        const basePatterns = workflowSource(file) ? [...SECRET_PATTERNS, ...WORKFLOW_PATTERNS] : executableSource(file) ? [...SECRET_PATTERNS, ...DANGEROUS_PATTERNS] : shellSource(file) ? [...SECRET_PATTERNS, ...SHELL_PATTERNS] : SECRET_PATTERNS;
        const patterns = inlineEventRule ? [...basePatterns, inlineEventRule] : basePatterns;
        for (const item of patterns) {
          if (item.name === "Credential assigned as a literal" && knownSecretMatch) continue;
          if (item.pattern.test(added)) {
            findings.push({
              severity: item.severity,
              file,
              line: lineNumber || null,
              vulnerability: item.name,
              evidence: "Added line matched deterministic rule \"" + item.name + "\"; source content is redacted to prevent credential disclosure.",
              remediation: item.severity === "critical"
                ? "Remove the credential or key material and rotate it if it was real."
                : "Replace the unsafe pattern with a validated, context-safe implementation.",
            });
          }
        }
      }
      lineNumber++;
      continue;
    }
    if (!line.startsWith("-") && !line.startsWith("\\") && lineNumber > 0) lineNumber++;
  }
  const blocked = findings.some((finding) => finding.severity === "critical" || finding.severity === "high");
  return { schema_version: 1, gate: blocked ? "BLOCK" : "PASS", findings };
}

export function scanSourceFiles(files) {
  if (!Array.isArray(files) || files.some((file) =>
    !file || typeof file.path !== "string" || !file.path.trim() || typeof file.content !== "string"
  )) {
    throw new Error("Source scan input must be an array of path/content files.");
  }
  const findings = [];
  for (const file of files) {
    if (!sourceExtension(file.path)) continue;
    const inlineEventRule = inlineEventHandlerRule(file.path);
    const basePatterns = workflowSource(file.path) ? [...SECRET_PATTERNS, ...WORKFLOW_PATTERNS] : executableSource(file.path) ? [...SECRET_PATTERNS, ...DANGEROUS_PATTERNS] : shellSource(file.path) ? [...SECRET_PATTERNS, ...SHELL_PATTERNS] : SECRET_PATTERNS;
    const patterns = inlineEventRule ? [...basePatterns, inlineEventRule] : basePatterns;
    const lines = file.content.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const knownSecretMatch = SECRET_PATTERNS.some((item) => item.name !== "Credential assigned as a literal" && item.pattern.test(line));
      for (const item of patterns) {
        if (item.name === "Credential assigned as a literal" && knownSecretMatch) continue;
        if (item.pattern.test(line)) {
          findings.push({
            severity: item.severity,
            file: file.path,
            line: index + 1,
            vulnerability: item.name,
            evidence: "Source line matched deterministic rule \"" + item.name + "\"; source content is redacted to prevent credential disclosure.",
            remediation: item.severity === "critical"
              ? "Remove the credential or key material and rotate it if it was real."
              : "Replace the unsafe pattern with a validated, context-safe implementation.",
          });
        }
      }
    }
  }
  const blocked = findings.some((finding) => finding.severity === "critical" || finding.severity === "high");
  return { schema_version: 1, gate: blocked ? "BLOCK" : "PASS", findings };
}

export function scanGitDiff() {
  const diff = execFileSync("git", ["diff", "--unified=0", "--", "src", ".github/agents", ".github/workflows", "docs", "scripts", "e2e", "public", "tests", "test", "assets", "tools"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return scanAddedLines(diff);
}

function main() {
  const report = scanGitDiff();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.gate !== "PASS") process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error("Security scan failed closed: " + String(error?.message || error));
    process.exitCode = 1;
  }
}
