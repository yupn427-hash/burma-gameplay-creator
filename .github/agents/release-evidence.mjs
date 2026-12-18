const REQUIRED_PR_WORKFLOWS = ["CI", "Browser E2E"];
const MAIN_CI_WORKFLOW = "CI";
const DEPLOY_WORKFLOW = "Build and deploy to Cloudflare Workers";

function latestRunFor(runs, { name, sha, event, branch, path }) {
  const matches = (Array.isArray(runs) ? runs : []).filter((run) =>
    run &&
    run.name === name &&
    run.head_sha === sha &&
    run.event === event &&
    (branch === undefined || run.head_branch === branch) &&
    (path === undefined || run.path === path)
  );
  matches.sort((a, b) => {
    const timeA = Date.parse(a.updated_at || a.created_at || "") || 0;
    const timeB = Date.parse(b.updated_at || b.created_at || "") || 0;
    return timeB - timeA || Number(b.run_attempt || 0) - Number(a.run_attempt || 0);
  });
  return matches[0] || null;
}

function successful(run) {
  return Boolean(
    run &&
    Number.isSafeInteger(run.id) && run.id > 0 &&
    Number.isSafeInteger(run.run_number) && run.run_number > 0 &&
    run.status === "completed" &&
    run.conclusion === "success"
  );
}

export function requiredPullRequestWorkflows(changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.some((file) => typeof file !== "string")) {
    throw new Error("Changed-file evidence must be an array of paths.");
  }
  const required = new Set(REQUIRED_PR_WORKFLOWS);
  if (changedFiles.some((file) =>
    file.startsWith(".github/agents/") ||
    file === ".github/workflows/validate-agent-queue.yml"
  )) {
    required.add("Validate Agent Queue");
  }
  if (changedFiles.some((file) => file.startsWith(".github/workflows/"))) {
    required.add("Validate GitHub Actions Workflows");
  }
  return [...required];
}

/**
 * A merged PR is not complete until its exact PR-head checks, main CI, and
 * production deployment (including the deployment workflow's health gates)
 * have all succeeded for the corresponding immutable commit SHAs.
 */
export function evaluateReleaseEvidence({
  pullRequest,
  prWorkflowRuns,
  mainWorkflowRuns,
  deploymentWorkflowRuns,
  deploymentWorkflowSteps,
  changedFiles,
} = {}) {
  const missing = [];
  const headSha = pullRequest?.head?.sha || pullRequest?.head_sha;
  const mergeSha = pullRequest?.merge_commit_sha;
  const baseRef = pullRequest?.base?.ref;

  if (pullRequest?.merged !== true || baseRef !== "main" || !mergeSha || !headSha) {
    return {
      complete: false,
      missing: ["A merged PR targeting main with exact head and merge commit SHAs"],
      evidence: null,
    };
  }

  let requiredChecks;
  try {
    requiredChecks = requiredPullRequestWorkflows(changedFiles);
  } catch (error) {
    return {
      complete: false,
      missing: [error.message],
      evidence: null,
    };
  }

  const matchingPrRuns = (Array.isArray(prWorkflowRuns) ? prWorkflowRuns : [])
    .filter((run) => run && run.head_sha === headSha && run.event === "pull_request");
  const workflowNames = new Set([...requiredChecks, ...matchingPrRuns.map((run) => run.name).filter((name) => typeof name === "string" && name)]);
  const prEvidence = {};
  for (const name of workflowNames) {
    const run = latestRunFor(matchingPrRuns, {
      name,
      sha: headSha,
      event: "pull_request",
    });
    if (!successful(run) && !(run && run.status === "completed" && run.conclusion === "skipped" && !requiredChecks.includes(name))) {
      missing.push("PR workflow '" + name + "' did not pass on head SHA " + headSha);
    } else if (successful(run)) {
      prEvidence[name] = { run_id: run.id, run_number: run.run_number, head_sha: headSha };
    }
  }

  const mainCi = latestRunFor(mainWorkflowRuns, {
    name: MAIN_CI_WORKFLOW,
    sha: mergeSha,
    event: "push",
    branch: "main",
  });
  if (!successful(mainCi)) {
    missing.push("Main CI did not pass on merge SHA " + mergeSha);
  }

  const deployment = latestRunFor(deploymentWorkflowRuns, {
    name: DEPLOY_WORKFLOW,
    sha: mergeSha,
    event: "workflow_dispatch",
    branch: "main",
    path: ".github/workflows/deploy-cloudflare.yml",
  });
  if (!successful(deployment)) {
    missing.push("Production deployment and its health gates did not pass on merge SHA " + mergeSha);
  }

  const verifiedDeploymentSteps = {};
  if (successful(deployment)) {
    const stepRecord = deploymentWorkflowSteps;
    const stepsMatchDeployment = Boolean(
      stepRecord &&
      stepRecord.run_id === deployment.id &&
      Array.isArray(stepRecord.steps)
    );
    const requiredDeploymentSteps = [
      ["worker_health", "Verify deployed Worker health and version"],
      ["homepage_smoke", "Smoke-test the deployed homepage"],
    ];
    for (const [key, name] of requiredDeploymentSteps) {
      const step = stepsMatchDeployment ? stepRecord.steps.find((item) => item?.name === name) : null;
      if (!step || !Number.isSafeInteger(step.number) || step.number < 1 ||
          step.status !== "completed" || step.conclusion !== "success") {
        missing.push("Production deployment step '" + name + "' did not pass on deployment run " + String(deployment.id));
      } else {
        verifiedDeploymentSteps[key] = { number: step.number, conclusion: step.conclusion };
      }
    }
  }

  if (missing.length) {
    return { complete: false, missing, evidence: null };
  }

  return {
    complete: true,
    missing: [],
    evidence: {
      schema_version: 1,
      pr_head_sha: headSha,
      merge_commit_sha: mergeSha,
      pr_workflows: prEvidence,
      main_ci_run_id: mainCi.id,
      deployment_run_id: deployment.id,
      deployment_conclusion: deployment.conclusion,
      deployment_health_steps: verifiedDeploymentSteps,
    },
  };
}
