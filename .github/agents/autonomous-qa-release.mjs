import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_HOME_MARKERS = Object.freeze([
  "MY GAMING AI AGENT",
  "PLAY WITH",
  "CREATE WITH AI.",
]);

const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_RETRY_DELAY_MS = 7 * 24 * 60 * 60 * 1000;
const BASE_RETRY_DELAY_MS = 15 * 60 * 1000;

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Deterministically maps every acceptance criterion to concrete passing test evidence.
 * Fails closed when any criterion is missing evidence, untested, or failed.
 */
export function evaluateAcceptanceMatrix({ acceptanceCriteria = [], testResults = [] } = {}) {
  const criteria = Array.isArray(acceptanceCriteria)
    ? acceptanceCriteria.filter(isNonEmptyString).map((item) => item.trim())
    : [];
  const results = Array.isArray(testResults) ? testResults : [];

  if (criteria.length === 0) {
    return {
      passed: false,
      total: 0,
      verifiedCount: 0,
      missingCount: 0,
      failedCount: 0,
      reason: "No acceptance criteria were provided for QA verification.",
      items: [],
    };
  }

  const byCriterion = new Map();
  for (const entry of results) {
    if (!entry || typeof entry !== "object" || !isNonEmptyString(entry.criterion)) continue;
    byCriterion.set(entry.criterion.trim(), entry);
  }

  const items = criteria.map((criterion) => {
    const match = byCriterion.get(criterion);
    if (!match) {
      return {
        criterion,
        status: "untested",
        evidence: null,
        testName: null,
      };
    }
    const evidence = isNonEmptyString(match.evidence) ? match.evidence.trim() : null;
    const testName = isNonEmptyString(match.testName) ? match.testName.trim() : null;
    if (match.passed === true && evidence) {
      return {
        criterion,
        status: "passed",
        evidence,
        testName,
      };
    }
    if (match.passed === true && !evidence) {
      return {
        criterion,
        status: "missing_evidence",
        evidence: null,
        testName,
      };
    }
    return {
      criterion,
      status: "failed",
      evidence,
      testName,
    };
  });

  const verifiedCount = items.filter((item) => item.status === "passed").length;
  const failedCount = items.filter((item) => item.status === "failed").length;
  const missingCount = items.filter(
    (item) => item.status === "untested" || item.status === "missing_evidence",
  ).length;
  const passed = verifiedCount === criteria.length && failedCount === 0 && missingCount === 0;

  return {
    passed,
    total: criteria.length,
    verifiedCount,
    missingCount,
    failedCount,
    reason: passed
      ? "All acceptance criteria have verified passing evidence."
      : `Acceptance matrix incomplete: ${verifiedCount}/${criteria.length} verified, ${failedCount} failed, ${missingCount} missing evidence.`,
    items,
  };
}

/**
 * Verifies a deployed Cloudflare Worker health endpoint and homepage HTML smoke markers.
 * Accepts an injectable fetchImpl so unit tests remain 100% offline.
 */
export async function verifyCloudflareDeploymentHealth({
  healthUrl,
  homeUrl,
  expectedVersion,
  homeMarkers = DEFAULT_HOME_MARKERS,
  fetchImpl = globalThis.fetch,
} = {}) {
  const errors = [];

  if (!isNonEmptyString(healthUrl) || !/^https?:\/\//i.test(healthUrl)) {
    errors.push("healthUrl must be an HTTP(S) URL.");
  }
  if (!isNonEmptyString(homeUrl) || !/^https?:\/\//i.test(homeUrl)) {
    errors.push("homeUrl must be an HTTP(S) URL.");
  }
  if (!isNonEmptyString(expectedVersion)) {
    errors.push("expectedVersion must be a non-empty commit SHA or version string.");
  }
  if (typeof fetchImpl !== "function") {
    errors.push("A fetch implementation is required.");
  }

  if (errors.length > 0) {
    return {
      verified: false,
      healthOk: false,
      versionMatched: false,
      homeOk: false,
      reportedVersion: null,
      missingMarkers: [...homeMarkers],
      errors,
    };
  }

  let healthOk = false;
  let versionMatched = false;
  let reportedVersion = null;
  try {
    const healthResponse = await fetchImpl(healthUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!healthResponse?.ok || healthResponse.status !== 200) {
      errors.push(`Health endpoint returned HTTP ${healthResponse?.status ?? "unknown"}; expected 200.`);
    } else {
      const payload = await healthResponse.json();
      reportedVersion = isNonEmptyString(payload?.version) ? payload.version.trim() : null;
      healthOk = payload?.status === "ok";
      versionMatched = reportedVersion === expectedVersion.trim();
      if (!healthOk) {
        errors.push(`Health payload status was "${String(payload?.status ?? "")}"; expected "ok".`);
      }
      if (!versionMatched) {
        errors.push(`Deployed version "${String(reportedVersion ?? "missing")}" did not match expected "${expectedVersion.trim()}".`);
      }
    }
  } catch (error) {
    errors.push(`Health endpoint request failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  let homeOk = false;
  const missingMarkers = [];
  try {
    const homeResponse = await fetchImpl(homeUrl, {
      method: "GET",
      headers: { Accept: "text/html" },
    });
    const contentType = String(homeResponse?.headers?.get?.("content-type") ?? "").toLowerCase();
    if (!homeResponse?.ok || homeResponse.status !== 200) {
      errors.push(`Homepage returned HTTP ${homeResponse?.status ?? "unknown"}; expected 200.`);
    } else if (!contentType.includes("text/html")) {
      errors.push(`Homepage content-type "${contentType || "missing"}" is not text/html.`);
    } else {
      const html = await homeResponse.text();
      if (!/<!doctype\s+html|<html[\s>]/i.test(html)) {
        errors.push("Homepage response did not contain an HTML document.");
      }
      for (const marker of homeMarkers) {
        if (!html.includes(marker)) missingMarkers.push(marker);
      }
      if (missingMarkers.length > 0) {
        errors.push(`Homepage HTML is missing expected marker(s): ${missingMarkers.join(", ")}.`);
      }
      homeOk = /<!doctype\s+html|<html[\s>]/i.test(html) && missingMarkers.length === 0;
    }
  } catch (error) {
    errors.push(`Homepage smoke test failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  return {
    verified: healthOk && versionMatched && homeOk && errors.length === 0,
    healthOk,
    versionMatched,
    homeOk,
    reportedVersion,
    missingMarkers,
    errors,
  };
}

function sanitizeTaskSlug(input) {
  return String(input || "task")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "task";
}

/**
 * Converts a QA, release, or deployment failure into a bounded repair task or blocker.
 * Quota waits never consume an automatic attempt budget.
 */
export function createFailureFollowupTask({
  stage = "qa",
  taskId = "unknown-task",
  errorSummary = "Unspecified failure",
  affectedFiles = [],
  failureKind = "runtime",
  attemptCount = 1,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  nowIso = new Date().toISOString(),
} = {}) {
  const safeStage = isNonEmptyString(stage) ? stage.trim().toLowerCase() : "qa";
  const safeTaskId = sanitizeTaskSlug(taskId);
  const safeError = String(errorSummary || "Unspecified failure").replace(/\s+/g, " ").trim().slice(0, 320);
  const safeAttempt = Math.max(0, Math.floor(Number(attemptCount) || 0));
  const safeMax = Math.max(1, Math.floor(Number(maxAttempts) || DEFAULT_MAX_ATTEMPTS));
  const isQuotaWait = failureKind === "quota";
  const isProtectedFailure = failureKind === "security" || failureKind === "owner_review";
  const nextAttemptCount = isQuotaWait ? safeAttempt : safeAttempt + 1;
  const shouldBlock = isProtectedFailure || (!isQuotaWait && nextAttemptCount >= safeMax);

  const nowMs = Date.parse(nowIso);
  const baseMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const delayMs = isQuotaWait
    ? BASE_RETRY_DELAY_MS
    : Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, Math.max(0, safeAttempt)));
  const retryAfter = shouldBlock ? null : new Date(baseMs + delayMs).toISOString();

  const files = Array.isArray(affectedFiles)
    ? [...new Set(affectedFiles.filter(isNonEmptyString).map((item) => item.trim()))].slice(0, 5)
    : [];

  const status = shouldBlock ? "blocked" : "queued";
  const actionType = shouldBlock ? "owner_blocker" : isQuotaWait ? "quota_retry" : "repair_task";
  const risk = isProtectedFailure || safeStage === "release" || safeStage === "deploy"
    ? "owner_review"
    : "routine";

  return {
    id: `${actionType === "owner_blocker" ? "block" : "repair"}-${safeStage}-${safeTaskId}-${nextAttemptCount}`,
    actionType,
    title: shouldBlock
      ? `Resolve ${safeStage} blocker for ${safeTaskId}`
      : isQuotaWait
        ? `Resume ${safeTaskId} after ${safeStage} quota reset`
        : `Repair ${safeStage} failure in ${safeTaskId}`,
    description: `${safeStage.toUpperCase()} reported ${failureKind} failure: ${safeError}`,
    status,
    priority: safeStage === "deploy" || safeStage === "release" ? 95 : 80,
    dependencies: [taskId],
    affected_files: files,
    attempt_count: nextAttemptCount,
    consumes_attempt: !isQuotaWait,
    retry_after: retryAfter,
    risk,
    requires_owner_review: risk === "owner_review" || shouldBlock,
    created_at: new Date(baseMs).toISOString(),
    updated_at: new Date(baseMs).toISOString(),
    acceptance_criteria: [
      `Root cause for "${safeError.slice(0, 100)}" is addressed with targeted tests.`,
      "Build, type-check, lint, and full test suite pass before retry or release.",
      ...(safeStage === "deploy" || safeStage === "release"
        ? ["Cloudflare Worker /health returns status ok for the exact commit SHA."]
        : []),
    ],
    checkpoint: shouldBlock
      ? `Blocked pending owner review (${failureKind} at ${safeStage}): ${safeError}`
      : `Queued for ${isQuotaWait ? "quota-safe resume" : "automated repair"} after ${retryAfter}.`,
  };
}

/**
 * Refuses to mark the overall project goal completed unless queue tasks, acceptance criteria,
 * release workflow evidence, and Cloudflare deployment health/version all pass.
 */
export function evaluateProjectGoalCompletion({
  queue = null,
  releaseEvidence = null,
  acceptanceMatrix = null,
  healthCheck = null,
} = {}) {
  const blockers = [];
  const checks = {
    queueComplete: false,
    acceptancePassed: false,
    releaseEvidenceVerified: false,
    deploymentHealthVerified: false,
  };

  const tasks = Array.isArray(queue?.tasks) ? queue.tasks : [];
  if (tasks.length === 0) {
    blockers.push("Repository task queue is missing or empty.");
  } else {
    const incomplete = tasks.filter((task) => task?.status !== "completed");
    if (incomplete.length === 0) {
      checks.queueComplete = true;
    } else {
      blockers.push(
        `${incomplete.length} queue task(s) remain incomplete: ${incomplete.slice(0, 5).map((t) => t.id || t.title).join(", ")}.`,
      );
    }
  }

  if (acceptanceMatrix?.passed === true && Number(acceptanceMatrix?.total) > 0) {
    checks.acceptancePassed = true;
  } else {
    blockers.push(
      isNonEmptyString(acceptanceMatrix?.reason)
        ? acceptanceMatrix.reason
        : "Feature acceptance criteria have not all been verified with passing evidence.",
    );
  }

  if (releaseEvidence?.verified === true) {
    checks.releaseEvidenceVerified = true;
  } else {
    blockers.push(
      isNonEmptyString(releaseEvidence?.reason)
        ? releaseEvidence.reason
        : "Release workflow evidence is missing or unverified.",
    );
  }

  if (healthCheck?.verified === true && healthCheck?.healthOk === true && healthCheck?.versionMatched === true && healthCheck?.homeOk === true) {
    checks.deploymentHealthVerified = true;
  } else {
    const detail = Array.isArray(healthCheck?.errors) && healthCheck.errors.length > 0
      ? healthCheck.errors.join(" ")
      : "Cloudflare Worker /health and homepage verification evidence is missing.";
    blockers.push(detail);
  }

  return {
    goalCompleted: blockers.length === 0,
    status: blockers.length === 0 ? "completed" : "pending_evidence",
    checks,
    blockers,
  };
}

async function runCli() {
  const cwd = process.cwd();
  const queueRaw = await fs.readFile(path.join(cwd, ".github", "agents", "tasks.json"), "utf8");
  const queue = JSON.parse(queueRaw);
  const report = evaluateProjectGoalCompletion({ queue });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.goalCompleted ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
