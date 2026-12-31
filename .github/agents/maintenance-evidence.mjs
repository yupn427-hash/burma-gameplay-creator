const OSV_QUERY_BATCH_URL = "https://api.osv.dev/v1/querybatch";
const OSV_VULNERABILITY_URL = "https://api.osv.dev/v1/vulns/";
const MAX_QUERY_BATCH = 500;
const MAX_ADVISORIES = 15;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parsePackageIdentity(raw) {
  if (typeof raw !== "string") return null;
  const separator = raw.lastIndexOf("@");
  if (separator <= 0 || separator === raw.length - 1) return null;
  const name = raw.slice(0, separator);
  const version = raw.slice(separator + 1);
  if (!name || !version || name.startsWith("file:") || version.startsWith("workspace:")) return null;
  return { name, version };
}

export function extractLockedNpmPackages(lockText) {
  let lock;
  try {
    lock = typeof lockText === "string" ? JSON.parse(lockText) : lockText;
  } catch {
    throw new Error("Lockfile is not valid JSON.");
  }
  if (!isRecord(lock) || !isRecord(lock.packages)) {
    throw new Error("Lockfile does not contain the expected packages object.");
  }
  const unique = new Map();
  for (const [key, entry] of Object.entries(lock.packages)) {
    let identity = null;
    if (Array.isArray(entry) && typeof entry[0] === "string") {
      identity = parsePackageIdentity(entry[0]);
    } else if (isRecord(entry) && typeof entry.version === "string" && entry.link !== true) {
      const markerIndex = key.lastIndexOf("node_modules/");
      if (markerIndex >= 0) {
        const pkgName = key.slice(markerIndex + "node_modules/".length).trim();
        const pkgVersion = entry.version.trim();
        if (pkgName && pkgVersion && !pkgName.startsWith("file:") && !pkgVersion.startsWith("workspace:")) {
          identity = { name: pkgName, version: pkgVersion };
        }
      }
    } else {
      identity = parsePackageIdentity(key);
    }
    if (!identity) continue;
    unique.set(identity.name + "@" + identity.version, identity);
  }
  return [...unique.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.version.localeCompare(b.version)
  );
}

async function requestJson(fetchImpl, url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    if (!response || response.ok !== true) {
      throw new Error("OSV API returned HTTP " + String(response?.status ?? "unknown") + ".");
    }
    return await response.json();
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("OSV API request timed out.");
    throw new Error("OSV API request failed: " + String(error?.message || error).slice(0, 300));
  } finally {
    clearTimeout(timeout);
  }
}

function severityOf(vulnerability) {
  const raw = vulnerability?.database_specific?.severity
    || vulnerability?.ecosystem_specific?.severity
    || "";
  const value = String(raw).toLowerCase();
  if (["critical", "high", "medium", "low"].includes(value)) return value;
  return "unknown";
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function scanLockedDependencies(lockText, {
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
  maxAdvisories = MAX_ADVISORIES,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required for the OSV scan.");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60000) {
    throw new Error("OSV timeout must be between 1,000 and 60,000 milliseconds.");
  }
  if (!Number.isSafeInteger(maxAdvisories) || maxAdvisories < 1 || maxAdvisories > 200) {
    throw new Error("OSV advisory limit must be between 1 and 200.");
  }

  const packages = extractLockedNpmPackages(lockText);
  if (!packages.length) {
    return { status: "ok", scanned_packages: 0, advisories: [], truncated: false, failed_details: 0 };
  }

  const packageAdvisories = new Map();
  for (let offset = 0; offset < packages.length; offset += MAX_QUERY_BATCH) {
    const batch = packages.slice(offset, offset + MAX_QUERY_BATCH);
    let pending = batch.map((item) => ({
      item,
      query: {
        package: { name: item.name, ecosystem: "npm" },
        version: item.version,
      },
    }));
    while (pending.length) {
      const response = await requestJson(fetchImpl, OSV_QUERY_BATCH_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ queries: pending.map((entry) => entry.query) }),
      }, timeoutMs);
      if (!Array.isArray(response?.results) || response.results.length !== pending.length) {
        throw new Error("OSV querybatch returned a result count that does not match the package batch.");
      }
      const nextPage = [];
      response.results.forEach((result, index) => {
        const entry = pending[index];
        for (const vulnerability of Array.isArray(result?.vulns) ? result.vulns : []) {
          if (typeof vulnerability?.id !== "string" || !vulnerability.id.trim()) continue;
          const existing = packageAdvisories.get(vulnerability.id) || [];
          if (!existing.some((item) => item.name === entry.item.name && item.version === entry.item.version)) {
            existing.push(entry.item);
          }
          packageAdvisories.set(vulnerability.id, existing);
        }
        if (typeof result?.next_page_token === "string" && result.next_page_token) {
          nextPage.push({
            item: entry.item,
            query: { ...entry.query, page_token: result.next_page_token },
          });
        }
      });
      pending = nextPage;
    }
  }

  const advisoryIds = [...packageAdvisories.keys()].sort();
  const selectedIds = advisoryIds.slice(0, maxAdvisories);
  let failedDetails = 0;
  const details = await mapLimit(selectedIds, 6, async (id) => {
    try {
      const vulnerability = await requestJson(
        fetchImpl,
        OSV_VULNERABILITY_URL + encodeURIComponent(id),
        { method: "GET", headers: { accept: "application/json" } },
        timeoutMs,
      );
      if (vulnerability.withdrawn) return { id, withdrawn: true };
      return {
        id,
        summary: String(vulnerability.summary || vulnerability.details || "No advisory summary supplied.").replace(/[\r\n]+/g, " ").slice(0, 180),
        severity: severityOf(vulnerability),
        modified: typeof vulnerability.modified === "string" ? vulnerability.modified : null,
        url: "https://osv.dev/vulnerability/" + encodeURIComponent(id),
        packages: packageAdvisories.get(id).slice(0, 25).map((item) => ({ name: item.name, version: item.version })),
        packages_truncated: packageAdvisories.get(id).length > 25,
      };
    } catch {
      failedDetails++;
      return null;
    }
  });
  const withdrawnCount = details.filter((item) => item?.withdrawn === true).length;
  const advisories = details.filter((item) => item && item.withdrawn !== true);
  return {
    status: failedDetails ? "partial" : "ok",
    scanned_packages: packages.length,
    advisory_count: advisories.length,
    advisories,
    withdrawn_count: withdrawnCount,
    truncated: advisoryIds.length > selectedIds.length,
    failed_details: failedDetails,
  };
}

function validTimestamp(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}

export function normalizeMaintenanceEvidence({
  workflowRuns = [],
  workflowAttempts = [],
  dependencyScan = { status: "unavailable", scanned_packages: 0, advisories: [], truncated: false, failed_details: 0 },
  workflowHistoryAvailable = true,
  workflowHistoryError = null,
  attemptHistoryAvailable = true,
  attemptHistoryTruncated = false,
  workflowHistoryTruncated = false,
  now = new Date().toISOString(),
} = {}) {
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new Error("Maintenance evidence timestamp must be valid.");
  if (!Array.isArray(workflowRuns) || !Array.isArray(workflowAttempts) || !isRecord(dependencyScan)) {
    throw new Error("Maintenance evidence inputs have an invalid shape.");
  }
  const cutoff = nowMs - MAX_AGE_MS;
  const recentRuns = workflowRuns.filter((run) => {
    const created = validTimestamp(run?.created_at);
    return created !== null && created >= cutoff && created <= nowMs;
  });

  const deployments = recentRuns.filter((run) =>
    run?.event === "workflow_dispatch" &&
    run?.head_branch === "main" &&
    (
      (run?.name === "Build and deploy to Cloudflare Workers" &&
        run?.path === ".github/workflows/deploy-cloudflare.yml") ||
      (run?.name === "GitHub Build and Cloudflare Deploy" &&
        run?.path === ".github/workflows/github-build.yml")
    )
  ).sort((a, b) => (validTimestamp(b.created_at) || 0) - (validTimestamp(a.created_at) || 0));
  const latestDeployment = deployments[0];
  const failedDeployment = latestDeployment && ["failure", "timed_out"].includes(latestDeployment.conclusion)
    ? {
      run_id: latestDeployment.id,
      run_number: latestDeployment.run_number,
      head_sha: latestDeployment.head_sha,
      conclusion: latestDeployment.conclusion,
      created_at: latestDeployment.created_at,
      url: typeof latestDeployment.html_url === "string" ? latestDeployment.html_url : null,
    }
    : null;

  const flakyTests = [];
  for (const record of workflowAttempts) {
    if (!record || record.complete !== true || !["CI", "Browser E2E"].includes(record.name) ||
        !Number.isSafeInteger(record.run_id) || !Array.isArray(record.attempts)) continue;
    const attempts = record.attempts
      .filter((item) => Number.isSafeInteger(item?.run_attempt) && typeof item.conclusion === "string")
      .sort((a, b) => a.run_attempt - b.run_attempt);
    if (attempts.length < 2) continue;
    const latest = attempts[attempts.length - 1];
    const earlierFailure = attempts.slice(0, -1).some((item) =>
      ["failure", "timed_out"].includes(item.conclusion)
    );
    if (earlierFailure && latest.conclusion === "success") {
      flakyTests.push({
        run_id: record.run_id,
        run_number: record.run_number,
        workflow: record.name,
        head_sha: record.head_sha,
        attempts: attempts.map((item) => ({ run_attempt: item.run_attempt, conclusion: item.conclusion })),
        url: typeof record.html_url === "string" ? record.html_url : null,
      });
    }
  }

  const advisories = Array.isArray(dependencyScan.advisories)
    ? dependencyScan.advisories.filter((item) => isRecord(item) && typeof item.id === "string")
    : [];
  return {
    schema_version: 1,
    generated_at: new Date(nowMs).toISOString(),
    workflow_history: {
      available: workflowHistoryAvailable === true,
      error: typeof workflowHistoryError === "string" ? workflowHistoryError.slice(0, 240) : null,
      attempt_history_available: attemptHistoryAvailable === true,
      attempt_history_truncated: attemptHistoryTruncated === true,
      history_truncated: workflowHistoryTruncated === true,
      recent_run_count: recentRuns.length,
      latest_deployment: latestDeployment ? {
        run_id: latestDeployment.id,
        conclusion: latestDeployment.conclusion || null,
        created_at: latestDeployment.created_at,
      } : null,
      failed_deployment: failedDeployment,
      flaky_tests: flakyTests.slice(0, 10),
    },
    dependency_scan: {
      status: ["ok", "partial", "unavailable"].includes(dependencyScan.status) ? dependencyScan.status : "unavailable",
      scanned_packages: Number.isSafeInteger(dependencyScan.scanned_packages) ? dependencyScan.scanned_packages : 0,
      advisory_count: Number.isSafeInteger(dependencyScan.advisory_count) ? dependencyScan.advisory_count : advisories.length,
      advisories: advisories.slice(0, MAX_ADVISORIES),
      truncated: dependencyScan.truncated === true || advisories.length > MAX_ADVISORIES,
      failed_details: Number.isSafeInteger(dependencyScan.failed_details) ? dependencyScan.failed_details : 0,
      error: typeof dependencyScan.error === "string" ? dependencyScan.error.slice(0, 240) : null,
    },
  };
}

export async function collectMaintenanceEvidence({
  workflowRuns,
  workflowAttempts = [],
  workflowHistoryAvailable = true,
  workflowHistoryError = null,
  attemptHistoryAvailable = true,
  attemptHistoryTruncated = false,
  workflowHistoryTruncated = false,
  lockText,
  fetchImpl = globalThis.fetch,
  now = new Date().toISOString(),
} = {}) {
  let dependencyScan;
  try {
    dependencyScan = await scanLockedDependencies(lockText, { fetchImpl });
  } catch (error) {
    dependencyScan = {
      status: "unavailable",
      scanned_packages: 0,
      advisory_count: 0,
      advisories: [],
      truncated: false,
      failed_details: 0,
      error: String(error?.message || error).slice(0, 300),
    };
  }
  return normalizeMaintenanceEvidence({
    workflowRuns,
    workflowAttempts,
    dependencyScan,
    workflowHistoryAvailable,
    workflowHistoryError,
    attemptHistoryAvailable,
    attemptHistoryTruncated,
    workflowHistoryTruncated,
    now,
  });
}
