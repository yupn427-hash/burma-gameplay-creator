import test from "node:test";
import assert from "node:assert/strict";
import {
  collectMaintenanceEvidence,
  extractLockedNpmPackages,
  normalizeMaintenanceEvidence,
  scanLockedDependencies,
} from "./maintenance-evidence.mjs";

const lock = {
  lockfileVersion: 1,
  packages: {
    "@scope/pkg": ["@scope/pkg@2.1.0", "", {}, "integrity"],
    "react": ["react@19.2.0", "", {}, "integrity"],
    "nested": ["nested@1.0.0", "", {}, "integrity"],
    "file:local": ["file:local@workspace:.", "", {}, "integrity"],
  },
};
const now = "2026-12-05T12:00:00.000Z";
const run = (name, id, conclusion, createdAt = "2026-12-05T10:00:00.000Z") => ({
  id, run_number: id, name, event: "workflow_dispatch", head_branch: "main",
  path: name === "GitHub Build and Cloudflare Deploy"
    ? ".github/workflows/github-build.yml"
    : ".github/workflows/deploy-cloudflare.yml",
  head_sha: "sha-" + id, status: "completed", conclusion, created_at: createdAt,
  html_url: "https://github.com/acme/repo/actions/runs/" + id,
});

test("extracts unique locked npm package names and exact versions", () => {
  assert.deepEqual(extractLockedNpmPackages(lock), [
    { name: "@scope/pkg", version: "2.1.0" },
    { name: "nested", version: "1.0.0" },
    { name: "react", version: "19.2.0" },
  ]);
  const npmLock = {
    lockfileVersion: 3,
    packages: {
      "": { name: "app", version: "1.0.0" },
      "node_modules/@scope/pkg": { version: "2.1.0" },
      "node_modules/react": { version: "19.2.0" },
      "node_modules/react/node_modules/nested": { version: "1.0.0" },
      "node_modules/workspace-link": { version: "0.0.1", link: true },
    },
  };
  assert.deepEqual(extractLockedNpmPackages(npmLock), [
    { name: "@scope/pkg", version: "2.1.0" },
    { name: "nested", version: "1.0.0" },
    { name: "react", version: "19.2.0" },
  ]);
  assert.throws(() => extractLockedNpmPackages("{bad json"), /not valid JSON/);
  assert.throws(() => extractLockedNpmPackages({ lockfileVersion: 1 }), /packages object/);
});

test("detects only the latest successful or failed run from the real manual production deploy workflows", () => {
  const evidence = normalizeMaintenanceEvidence({
    now,
    workflowRuns: [
      run("Build and deploy to Cloudflare Workers", 1, "failure", "2026-12-04T10:00:00.000Z"),
      run("GitHub Build and Cloudflare Deploy", 2, "success", "2026-12-05T10:00:00.000Z"),
    ],
  });
  assert.equal(evidence.workflow_history.latest_deployment.run_id, 2);
  assert.equal(evidence.workflow_history.failed_deployment, null);

  const failed = normalizeMaintenanceEvidence({
    now,
    workflowRuns: [run("Build and deploy to Cloudflare Workers", 3, "failure")],
  });
  assert.equal(failed.workflow_history.latest_deployment.run_id, 3);
  assert.equal(failed.workflow_history.failed_deployment.run_id, 3);
  assert.equal(failed.workflow_history.failed_deployment.conclusion, "failure");
});

test("does not misclassify push workflows or lookalike workflow names as production deployments", () => {
  const pushRun = { ...run("Build and deploy to Cloudflare Workers", 4, "failure"), event: "push" };
  const lookalike = {
    ...run("Build and deploy to Cloudflare Workers", 5, "failure"),
    path: ".github/workflows/untrusted-deploy.yml",
  };
  const evidence = normalizeMaintenanceEvidence({ now, workflowRuns: [pushRun, lookalike] });
  assert.equal(evidence.workflow_history.latest_deployment, null);
  assert.equal(evidence.workflow_history.failed_deployment, null);
});

test("detects a flaky test only when an earlier attempt failed and the latest passed", () => {
  const evidence = normalizeMaintenanceEvidence({
    now,
    workflowRuns: [],
    workflowAttempts: [
      {
        run_id: 9, run_number: 9, name: "CI", head_sha: "same-sha",
        complete: true,
        attempts: [
          { run_attempt: 1, conclusion: "failure" },
          { run_attempt: 2, conclusion: "success" },
        ],
      },
      {
        run_id: 10, run_number: 10, name: "Browser E2E", head_sha: "other-sha",
        complete: true,
        attempts: [
          { run_attempt: 1, conclusion: "success" },
          { run_attempt: 2, conclusion: "success" },
        ],
      },
    ],
  });
  assert.equal(evidence.workflow_history.flaky_tests.length, 1);
  assert.equal(evidence.workflow_history.flaky_tests[0].run_id, 9);
});

test("queries the exact locked dependency set and hydrates OSV advisory details", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith("/querybatch")) {
      const payload = JSON.parse(options.body);
      assert.equal(payload.queries.length, 3);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            { vulns: [{ id: "GHSA-test-1111-aaaa" }] },
            { vulns: [] },
            { vulns: [{ id: "GHSA-test-1111-aaaa" }] },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: "GHSA-test-1111-aaaa",
        summary: "Test vulnerability",
        database_specific: { severity: "HIGH" },
        modified: "2026-12-04T00:00:00.000Z",
      }),
    };
  };
  const result = await scanLockedDependencies(lock, { fetchImpl });
  assert.equal(result.status, "ok");
  assert.equal(result.scanned_packages, 3);
  assert.equal(result.advisory_count, 1);
  assert.equal(result.advisories[0].severity, "high");
  assert.equal(result.advisories[0].packages.length, 2);
  assert.equal(calls.length, 2);
});

test("fails closed to unavailable dependency evidence when OSV returns an error", async () => {
  const result = await collectMaintenanceEvidence({
    workflowRuns: [],
    lockText: lock,
    now,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  assert.equal(result.dependency_scan.status, "unavailable");
  assert.equal(result.dependency_scan.advisories.length, 0);
});

test("bounds vulnerability details and marks truncation", async () => {
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/querybatch")) {
      const queries = JSON.parse(options.body).queries;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: queries.map((_, index) => ({ vulns: [{ id: "GHSA-test-" + String(index).padStart(4, "0") + "-aaaa" }] })),
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: url.split("/").at(-1), summary: "Test", database_specific: { severity: "CRITICAL" } }),
    };
  };
  const result = await scanLockedDependencies({
    packages: Object.fromEntries(Array.from({ length: 3 }, (_, index) => [
      "pkg" + index, ["pkg" + index + "@1.0." + index, "", {}, "integrity"],
    ])),
  }, { fetchImpl, maxAdvisories: 2 });
  assert.equal(result.advisories.length, 2);
  assert.equal(result.truncated, true);
});

test("follows per-package OSV querybatch pagination tokens", async () => {
  const queryPages = [];
  const detailIds = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/querybatch")) {
      const query = JSON.parse(options.body).queries[0];
      queryPages.push(query.page_token || null);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: query.page_token
            ? [{ vulns: [{ id: "GHSA-page-two-1234" }] }]
            : [{ vulns: [{ id: "GHSA-page-one-1234" }], next_page_token: "page-two-token" }],
        }),
      };
    }
    const id = url.split("/").at(-1);
    detailIds.push(id);
    return {
      ok: true,
      status: 200,
      json: async () => ({ id, summary: id, database_specific: { severity: "MEDIUM" } }),
    };
  };
  const result = await scanLockedDependencies({
    packages: { "react": ["react@19.2.0", "", {}, "integrity"] },
  }, { fetchImpl });
  assert.deepEqual(queryPages, [null, "page-two-token"]);
  assert.deepEqual(detailIds.sort(), ["GHSA-page-one-1234", "GHSA-page-two-1234"]);
  assert.equal(result.advisory_count, 2);
});

test("does not surface withdrawn OSV advisories as actionable dependency risks", async () => {
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith("/querybatch")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ results: [{ vulns: [{ id: "GHSA-withdrawn-1234" }] }] }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: "GHSA-withdrawn-1234",
        withdrawn: "2026-12-04T00:00:00.000Z",
        summary: "Withdrawn advisory",
      }),
    };
  };
  const result = await scanLockedDependencies({
    packages: { "react": ["react@19.2.0", "", {}, "integrity"] },
  }, { fetchImpl });
  assert.equal(result.advisory_count, 0);
  assert.equal(result.withdrawn_count, 1);
  assert.deepEqual(result.advisories, []);
});
