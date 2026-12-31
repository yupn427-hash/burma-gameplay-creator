import test from 'node:test';
import assert from 'node:assert/strict';
import { rollbackWorkerVersion, validateRollbackInput } from './release-rollback.mjs';

const accountId = 'account-123';
const apiToken = 'test-token';
const workerName = 'burma-gameplay-creator';
const versionId = '18f97339-c287-4872-9bdd-e2135c07ec12';
const deploymentId = '182bd5e5-6e1a-4fe4-a799-aa6d9a6ab26e';

function apiResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

function validInput(overrides = {}) {
  return {
    accountId,
    apiToken,
    workerName,
    versionId,
    confirmRollback: true,
    confirmStorageCompatibility: true,
    ...overrides
  };
}

test('validateRollbackInput requires a valid Version UUID and both owner confirmations', () => {
  assert.throws(() => validateRollbackInput(validInput({ versionId: 'latest' })), /Version UUID/);
  assert.throws(() => validateRollbackInput(validInput({ confirmRollback: false })), /owner confirmation/);
  assert.throws(() => validateRollbackInput(validInput({ confirmStorageCompatibility: false })), /compatibility confirmation/);
});

test('rollbackWorkerVersion creates and verifies a 100% deployment for the exact version', async () => {
  const calls = [];
  const responses = [
    apiResponse({ success: true, result: { items: [{ id: versionId }] } }),
    apiResponse({
      success: true,
      result: { id: deploymentId, versions: [{ version_id: versionId, percentage: 100 }] }
    }),
    apiResponse({
      success: true,
      result: { id: deploymentId, versions: [{ version_id: versionId, percentage: 100 }] }
    })
  ];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return responses.shift();
  };

  const result = await rollbackWorkerVersion({ ...validInput(), fetchImpl });

  assert.deepStrictEqual(result, {
    status: 'verified',
    workerName,
    versionId,
    deploymentId
  });
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[1].options.method, 'POST');
  assert.deepStrictEqual(JSON.parse(calls[1].options.body), {
    strategy: 'percentage',
    versions: [{ version_id: versionId, percentage: 100 }],
    annotations: {
      'workers/message': `Manual rollback to version ${versionId}`,
      'workers/triggered_by': 'owner-approved-github-actions-rollback'
    }
  });
  assert.ok(calls[2].url.endsWith(`/deployments/${deploymentId}`));
});

test('rollbackWorkerVersion does not call Cloudflare without both explicit confirmations', async () => {
  let callCount = 0;
  const fetchImpl = async () => {
    callCount += 1;
    return apiResponse({ success: true, result: {} });
  };

  await assert.rejects(
    rollbackWorkerVersion({
      ...validInput({ confirmStorageCompatibility: false }),
      fetchImpl
    }),
    /compatibility confirmation/
  );
  assert.strictEqual(callCount, 0);
});

test('rollbackWorkerVersion stops when the requested version is not deployable', async () => {
  let callCount = 0;
  const fetchImpl = async () => {
    callCount += 1;
    return apiResponse({
      success: true,
      result: { items: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] }
    });
  };

  await assert.rejects(
    rollbackWorkerVersion({ ...validInput(), fetchImpl }),
    /not currently deployable/
  );
  assert.strictEqual(callCount, 1);
});

test('rollbackWorkerVersion stops when Cloudflare rejects the preflight request', async () => {
  let callCount = 0;
  const fetchImpl = async () => {
    callCount += 1;
    return apiResponse({
      success: false,
      errors: [{ message: 'permission denied' }]
    }, 403);
  };

  await assert.rejects(
    rollbackWorkerVersion({ ...validInput(), fetchImpl }),
    /permission denied/
  );
  assert.strictEqual(callCount, 1);
});

test('rollbackWorkerVersion fails if Cloudflare reports a different deployed version', async () => {
  const responses = [
    apiResponse({ success: true, result: { items: [{ id: versionId }] } }),
    apiResponse({
      success: true,
      result: { id: deploymentId, versions: [{ version_id: versionId, percentage: 100 }] }
    }),
    apiResponse({
      success: true,
      result: {
        id: deploymentId,
        versions: [{ version_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', percentage: 100 }]
      }
    })
  ];
  const fetchImpl = async () => responses.shift();

  await assert.rejects(
    rollbackWorkerVersion({ ...validInput(), fetchImpl }),
    /Rollback verification failed/
  );
});

test('rollbackWorkerVersion fails closed when the create response is malformed', async () => {
  const responses = [
    apiResponse({ success: true, result: { items: [{ id: versionId }] } }),
    apiResponse({ success: true, result: { id: deploymentId, versions: [] } })
  ];
  let callCount = 0;
  const fetchImpl = async () => {
    callCount += 1;
    return responses.shift();
  };

  await assert.rejects(
    rollbackWorkerVersion({ ...validInput(), fetchImpl }),
    /Rollback verification failed/
  );
  assert.strictEqual(callCount, 2);
});
