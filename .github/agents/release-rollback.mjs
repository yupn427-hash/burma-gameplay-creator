import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const API_BASE_URL = 'https://api.cloudflare.com/client/v4';
const VERSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireNonEmptyString(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required rollback setting: ${name}`);
  }
  return value.trim();
}

export function validateRollbackInput({
  accountId,
  apiToken,
  workerName,
  versionId,
  confirmRollback,
  confirmStorageCompatibility
}) {
  requireNonEmptyString(accountId, 'CLOUDFLARE_ACCOUNT_ID');
  requireNonEmptyString(apiToken, 'CLOUDFLARE_API_TOKEN');
  requireNonEmptyString(workerName, 'CLOUDFLARE_WORKER_NAME');

  if (typeof versionId !== 'string' || !VERSION_ID_PATTERN.test(versionId)) {
    throw new Error('ROLLBACK_VERSION_ID must be a valid Cloudflare Version UUID.');
  }
  if (confirmRollback !== 'true' && confirmRollback !== true) {
    throw new Error('Rollback requires explicit owner confirmation.');
  }
  if (confirmStorageCompatibility !== 'true' && confirmStorageCompatibility !== true) {
    throw new Error('Rollback requires explicit storage/schema compatibility confirmation.');
  }
}

function getApiErrorMessage(payload) {
  const messages = Array.isArray(payload?.errors)
    ? payload.errors.map((item) => item?.message).filter(Boolean)
    : [];
  return messages.length > 0 ? messages.join('; ') : 'Cloudflare returned an unsuccessful API response.';
}

async function cloudflareRequest({ fetchImpl, apiToken, path, method = 'GET', body }) {
  const response = await fetchImpl(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json'
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare API returned invalid JSON for ${method} ${path} (HTTP ${response.status}).`);
  }

  if (!response.ok || payload?.success !== true) {
    throw new Error(`Cloudflare API request failed for ${method} ${path} (HTTP ${response.status}): ${getApiErrorMessage(payload)}`);
  }

  return payload;
}

function assertDeploymentTargetsVersion(deployment, versionId) {
  if (
    !deployment ||
    typeof deployment.id !== 'string' ||
    !Array.isArray(deployment.versions) ||
    deployment.versions.length !== 1 ||
    deployment.versions[0]?.version_id !== versionId ||
    deployment.versions[0]?.percentage !== 100
  ) {
    throw new Error('Rollback verification failed: the deployment is not confirmed at 100% on the requested version.');
  }
}

export async function rollbackWorkerVersion({
  accountId,
  apiToken,
  workerName,
  versionId,
  confirmRollback,
  confirmStorageCompatibility,
  fetchImpl = globalThis.fetch
}) {
  validateRollbackInput({
    accountId,
    apiToken,
    workerName,
    versionId,
    confirmRollback,
    confirmStorageCompatibility
  });

  if (typeof fetchImpl !== 'function') {
    throw new Error('A fetch implementation is required to call the Cloudflare API.');
  }

  const encodedAccountId = encodeURIComponent(accountId.trim());
  const encodedWorkerName = encodeURIComponent(workerName.trim());
  const encodedVersionId = encodeURIComponent(versionId);
  const scriptPath = `/accounts/${encodedAccountId}/workers/scripts/${encodedWorkerName}`;

  // Cloudflare's deployable=true filter excludes versions that cannot be used
  // in a new deployment (including versions no longer retained for rollback).
  const versionsResponse = await cloudflareRequest({
    fetchImpl,
    apiToken,
    path: `${scriptPath}/versions?deployable=true`
  });
  const deployableVersions = versionsResponse.result?.items;
  if (!Array.isArray(deployableVersions)) {
    throw new Error('Cloudflare version preflight failed: response did not contain a versions list.');
  }
  if (!deployableVersions.some((version) => version?.id === versionId)) {
    throw new Error('Rollback stopped: the requested Version ID is not currently deployable.');
  }

  const deploymentPayload = {
    strategy: 'percentage',
    versions: [{ version_id: versionId, percentage: 100 }],
    annotations: {
      'workers/message': `Manual rollback to version ${versionId}`,
      'workers/triggered_by': 'owner-approved-github-actions-rollback'
    }
  };

  const createResponse = await cloudflareRequest({
    fetchImpl,
    apiToken,
    path: `${scriptPath}/deployments`,
    method: 'POST',
    body: deploymentPayload
  });

  const createdDeployment = createResponse.result;
  assertDeploymentTargetsVersion(createdDeployment, versionId);

  const verificationResponse = await cloudflareRequest({
    fetchImpl,
    apiToken,
    path: `${scriptPath}/deployments/${encodeURIComponent(createdDeployment.id)}`
  });
  assertDeploymentTargetsVersion(verificationResponse.result, versionId);

  return {
    status: 'verified',
    workerName,
    versionId,
    deploymentId: verificationResponse.result.id
  };
}

async function runFromEnvironment() {
  const result = await rollbackWorkerVersion({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    workerName: process.env.CLOUDFLARE_WORKER_NAME,
    versionId: process.env.ROLLBACK_VERSION_ID,
    confirmRollback: process.env.CONFIRM_ROLLBACK,
    confirmStorageCompatibility: process.env.CONFIRM_STORAGE_COMPATIBILITY
  });

  console.log(`Rollback deployment verified: worker=${result.workerName}, version=${result.versionId}, deployment=${result.deploymentId}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runFromEnvironment().catch((error) => {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    const message = error instanceof Error ? error.message : String(error);
    console.error(token ? message.split(token).join('[REDACTED]') : message);
    process.exitCode = 1;
  });
}
