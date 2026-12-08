import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const DISPATCH_LABEL = "dispatcher:auto";
export const TASK_MARKER = "<!-- ai-agent-task -->";
export const DISPATCHER_WORKFLOW_PATH = ".github/workflows/dispatcher-auto-run.yml";
export const PROOF_SCHEMA_VERSION = 1;

function normalizeLogin(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function issueLabels(issue) {
  if (!Array.isArray(issue?.labels)) return [];
  return issue.labels
    .map((label) => (typeof label === "string" ? label : label?.name))
    .filter((label) => typeof label === "string")
    .map((label) => label.trim().toLowerCase())
    .filter(Boolean);
}

export function extractIssueTask(body) {
  if (typeof body !== "string") {
    return { valid: false, task: "", reason: "Issue body is missing." };
  }
  const lines = body.split(/\r?\n/);
  const markerLines = lines.filter((line) => line.trim() === TASK_MARKER);
  if (markerLines.length !== 1) {
    return { valid: false, task: "", reason: "Issue must contain exactly one ai-agent-task marker line." };
  }
  const task = lines.filter((line) => line.trim() !== TASK_MARKER).join("\n").trim();
  if (!task) return { valid: false, task: "", reason: "Issue task is empty." };
  if (Array.from(task).length > 5000) {
    return { valid: false, task: "", reason: "Issue task exceeds 5000 characters." };
  }
  return { valid: true, task, reason: "" };
}

export function validateDispatcherIssue({
  action,
  issue,
  repositoryOwner,
} = {}) {
  if (action !== "opened") {
    return { allowed: false, reason: "Only the issues.opened event is accepted." };
  }
  if (!issue || typeof issue !== "object" || issue.pull_request) {
    return { allowed: false, reason: "The event does not contain a regular issue." };
  }
  if (issue.state !== "open") {
    return { allowed: false, reason: "The issue must be open." };
  }

  const owner = normalizeLogin(repositoryOwner);
  const author = normalizeLogin(issue.user?.login);
  if (!owner || author !== owner || issue.author_association !== "OWNER") {
    return { allowed: false, reason: "Only an issue opened by the repository Owner is accepted." };
  }
  if (!issueLabels(issue).includes(DISPATCH_LABEL)) {
    return { allowed: false, reason: "The issue is missing the dispatcher:auto label." };
  }

  const parsed = extractIssueTask(issue.body);
  if (!parsed.valid) return { allowed: false, reason: parsed.reason };

  const issueNumber = Number(issue.number);
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) {
    return { allowed: false, reason: "The issue number is invalid." };
  }

  return {
    allowed: true,
    reason: "Owner issue and dispatcher:auto label verified.",
    issueNumber,
    task: parsed.task,
    taskId: "dispatcher-issue-" + issueNumber,
    attemptCount: 1,
  };
}

export function createDispatcherProof({
  repository,
  runId,
  issueNumber,
  ownerLogin,
  task,
} = {}) {
  if (typeof repository !== "string" || !repository.includes("/")) {
    throw new TypeError("A repository in owner/name form is required.");
  }
  if (!/^[1-9][0-9]*$/.test(String(runId))) {
    throw new TypeError("A positive dispatcher run ID is required.");
  }
  if (!Number.isSafeInteger(Number(issueNumber)) || Number(issueNumber) < 1) {
    throw new TypeError("A positive issue number is required.");
  }
  if (typeof task !== "string" || !task.trim()) {
    throw new TypeError("A non-empty task is required.");
  }
  const normalizedOwner = normalizeLogin(ownerLogin);
  if (!normalizedOwner) throw new TypeError("The repository Owner login is required.");

  return {
    schema_version: PROOF_SCHEMA_VERSION,
    repository,
    run_id: Number(runId),
    issue_number: Number(issueNumber),
    owner_login: normalizedOwner,
    task_id: "dispatcher-issue-" + Number(issueNumber),
    task_sha256: createHash("sha256").update(task.trim(), "utf8").digest("hex"),
  };
}

export function verifyAgentHandoff({
  run,
  proof,
  issue,
  repository,
  repositoryOwner,
  runId,
  issueNumber,
  taskId,
  task,
} = {}) {
  const fail = (reason) => ({ valid: false, reason });
  const owner = normalizeLogin(repositoryOwner);
  const issueNumberValue = Number(issueNumber);

  if (!run || typeof run !== "object") return fail("Dispatcher workflow run metadata is missing.");
  if (Number(run.id) !== Number(runId)) return fail("Dispatcher workflow run ID does not match.");
  if (run.event !== "issues" || run.status !== "completed" || run.conclusion !== "success") {
    return fail("Dispatcher workflow run must be a successful completed issues event.");
  }
  const workflowPath = String(run.path || "").split("@")[0];
  if (workflowPath !== DISPATCHER_WORKFLOW_PATH) {
    return fail("Workflow run did not originate from the Dispatcher Auto Run workflow.");
  }
  if (String(run.head_branch || "") !== "main") {
    return fail("Dispatcher workflow must run from main.");
  }
  if (normalizeLogin(run.actor?.login) !== owner) {
    return fail("Dispatcher workflow actor is not the repository Owner.");
  }
  if (String(run.repository?.full_name || "").toLowerCase() !== String(repository).toLowerCase()) {
    return fail("Dispatcher workflow repository does not match.");
  }

  if (!proof || typeof proof !== "object" || proof.schema_version !== PROOF_SCHEMA_VERSION) {
    return fail("Dispatcher proof artifact is missing or has an unsupported schema.");
  }
  if (proof.repository !== repository || Number(proof.run_id) !== Number(runId)) {
    return fail("Dispatcher proof repository or run identity does not match.");
  }
  if (Number(proof.issue_number) !== issueNumberValue) {
    return fail("Dispatcher proof issue number does not match.");
  }
  if (normalizeLogin(proof.owner_login) !== owner) {
    return fail("Dispatcher proof Owner identity does not match.");
  }
  if (proof.task_id !== taskId || taskId !== "dispatcher-issue-" + issueNumberValue) {
    return fail("Dispatcher proof task ID does not match the issue.");
  }
  if (typeof task !== "string" || !task.trim()) {
    return fail("Agent Team task input is missing.");
  }
  const taskHash = createHash("sha256").update(task.trim(), "utf8").digest("hex");
  if (proof.task_sha256 !== taskHash) {
    return fail("Agent Team task input does not match the Dispatcher proof.");
  }

  if (!issue || typeof issue !== "object" || issue.pull_request) {
    return fail("The referenced issue is missing or is not a regular issue.");
  }
  if (Number(issue.number) !== issueNumberValue || issue.state !== "open") {
    return fail("The referenced issue number or state does not match.");
  }
  if (issue.author_association !== "OWNER" || normalizeLogin(issue.user?.login) !== owner) {
    return fail("The referenced issue was not opened by the repository Owner.");
  }
  if (!issueLabels(issue).includes(DISPATCH_LABEL)) {
    return fail("The referenced issue no longer has the dispatcher:auto label.");
  }
  const parsed = extractIssueTask(issue.body);
  if (!parsed.valid || parsed.task !== task.trim()) {
    return fail("The referenced issue task does not match the Agent Team task input.");
  }

  return { valid: true, reason: "Dispatcher run, proof artifact, Owner issue and task identity verified." };
}

function writeOutput(outputPath, values) {
  if (!outputPath) throw new Error("GITHUB_OUTPUT is required.");
  const lines = [];
  for (const [key, value] of Object.entries(values)) {
    const text = String(value ?? "");
    if (text.includes("\n") || text.includes("\r")) {
      const delimiter = "DISPATCH_" + createHash("sha256").update(key + text).digest("hex").slice(0, 24);
      if (text.split(/\r?\n/).includes(delimiter)) throw new Error("Unable to create a safe workflow output delimiter.");
      lines.push(key + "<<" + delimiter, text, delimiter);
    } else {
      lines.push(key + "=" + text);
    }
  }
  fs.appendFileSync(outputPath, lines.join("\n") + "\n", "utf8");
}

function readJson(filePath, label) {
  if (!filePath) throw new Error(label + " path is required.");
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function main() {
  const mode = process.argv[2];
  if (mode === "validate-issue") {
    const event = readJson(process.env.GITHUB_EVENT_PATH, "GitHub event");
    const result = validateDispatcherIssue({
      action: event.action,
      issue: event.issue,
      repositoryOwner: process.env.REPOSITORY_OWNER,
    });
    writeOutput(process.env.GITHUB_OUTPUT, {
      allowed: result.allowed,
      reason: result.reason,
      issue_number: result.issueNumber || "",
      task_id: result.taskId || "",
      attempt_count: result.attemptCount || "",
      task: result.task || "",
    });
    if (!result.allowed) {
      console.error("Dispatcher denied issue: " + result.reason);
      process.exitCode = 1;
    }
    return;
  }

  if (mode === "create-proof") {
    const proof = createDispatcherProof({
      repository: process.env.GITHUB_REPOSITORY,
      runId: process.env.GITHUB_RUN_ID,
      issueNumber: process.env.ISSUE_NUMBER,
      ownerLogin: process.env.REPOSITORY_OWNER,
      task: process.env.TASK,
    });
    const outputPath = process.env.PROOF_OUTPUT_PATH;
    if (!outputPath) throw new Error("PROOF_OUTPUT_PATH is required.");
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(proof, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    return;
  }

  if (mode === "verify-handoff") {
    const result = verifyAgentHandoff({
      run: readJson(process.env.DISPATCHER_RUN_JSON, "Dispatcher run"),
      proof: readJson(process.env.DISPATCHER_PROOF_JSON, "Dispatcher proof"),
      issue: readJson(process.env.DISPATCHER_ISSUE_JSON, "Dispatcher issue"),
      repository: process.env.GITHUB_REPOSITORY,
      repositoryOwner: process.env.REPOSITORY_OWNER,
      runId: process.env.DISPATCHER_RUN_ID,
      issueNumber: process.env.ISSUE_NUMBER,
      taskId: process.env.TASK_ID,
      task: process.env.TASK,
    });
    if (!result.valid) throw new Error("Dispatcher handoff verification failed: " + result.reason);
    console.log(result.reason);
    return;
  }

  throw new Error("Unsupported dispatcher helper mode.");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
