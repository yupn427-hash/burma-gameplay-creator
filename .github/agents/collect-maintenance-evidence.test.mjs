import test from "node:test";
import assert from "node:assert/strict";
import { collectMaintenanceEvidenceFromGitHub } from "./collect-maintenance-evidence.mjs";

const lockText = JSON.stringify({
  lockfileVersion: 1,
  packages: { "react": ["react@19.2.0", "", {}, "integrity"] },
});
const now = "2026-12-05T12:00:00.000Z";

test("collects bounded workflow history and exact retry attempts", async () => {
  const calls = [];
  const evidence = await collectMaintenanceEvidenceFromGitHub({
    repository: "acme/repo",
    lockText,
    now,
    ghPaginatedArrayImpl: (args, field) => {
      calls.push({ args, field });
      return [{
        id: 10,
        run_number: 10,
        name: "CI",
        head_sha: "same-sha",
        head_branch: "main",
        event: "push",
        run_attempt: 2,
        created_at: "2026-12-05T10:00:00.000Z",
        html_url: "https://github.com/acme/repo/actions/runs/10",
      }];
    },
    ghJsonImpl: (args) => {
      calls.push(args);
      const attemptPath = args.at(-1);
      const attempt = Number(String(attemptPath).split("/").at(-1));
      return {
        run_attempt: attempt,
        status: "completed",
        conclusion: attempt === 1 ? "failure" : "success",
      };
    },
    fetchImpl: async (url, options = {}) => {
      if (url.endsWith("/querybatch")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ results: [{ vulns: [] }] }),
        };
      }
      throw new Error("Unexpected OSV request.");
    },
  });
  assert.equal(evidence.workflow_history.available, true);
  assert.equal(evidence.workflow_history.flaky_tests.length, 1);
  assert.equal(evidence.workflow_history.flaky_tests[0].run_id, 10);
  assert.equal(evidence.dependency_scan.status, "ok");
  assert.equal(calls.length, 3);
});

test("does not invent workflow health when GitHub history is unavailable", async () => {
  const evidence = await collectMaintenanceEvidenceFromGitHub({
    repository: "acme/repo",
    lockText,
    now,
    ghPaginatedArrayImpl: () => { throw new Error("API permission denied"); },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ results: [{ vulns: [] }] }) }),
  });
  assert.equal(evidence.workflow_history.available, false);
  assert.match(evidence.workflow_history.error, /permission denied/);
  assert.equal(evidence.workflow_history.failed_deployment, null);
  assert.equal(evidence.workflow_history.flaky_tests.length, 0);
});

test("fails closed on malformed repository names", async () => {
  await assert.rejects(
    collectMaintenanceEvidenceFromGitHub({ repository: "not a repo", lockText }),
    /owner\/name/,
  );
});
