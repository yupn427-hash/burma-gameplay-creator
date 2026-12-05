import { describe, expect, it, vi } from 'vitest';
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

describe('validateRollbackInput', () => {
  it('requires a valid version UUID and both owner confirmations', () => {
    expect(() => validateRollbackInput(validInput({ versionId: 'latest' }))).toThrow(/Version UUID/);
    expect(() => validateRollbackInput(validInput({ confirmRollback: false }))).toThrow(/owner confirmation/);
    expect(() => validateRollbackInput(validInput({ confirmStorageCompatibility: false }))).toThrow(/compatibility confirmation/);
  });
});

describe('rollbackWorkerVersion', () => {
  it('creates a 100% deployment and verifies the exact deployment returned by Cloudflare', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: { items: [{ id: versionId }] }
      }))
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: {
          id: deploymentId,
          versions: [{ version_id: versionId, percentage: 100 }]
        }
      }))
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: {
          id: deploymentId,
          versions: [{ version_id: versionId, percentage: 100 }]
        }
      }));

    const result = await rollbackWorkerVersion({ ...validInput(), fetchImpl });

    expect(result).toEqual({
      status: 'verified',
      workerName,
      versionId,
      deploymentId
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({
      strategy: 'percentage',
      versions: [{ version_id: versionId, percentage: 100 }]
    });
    expect(fetchImpl.mock.calls[2][0]).toContain(`/deployments/${deploymentId}`);
  });

  it('does not call Cloudflare without both explicit confirmations', async () => {
    const fetchImpl = vi.fn();
    await expect(rollbackWorkerVersion({
      ...validInput({ confirmStorageCompatibility: false }),
      fetchImpl
    })).rejects.toThrow(/compatibility confirmation/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops before creating a deployment when the requested version is not deployable', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(apiResponse({
      success: true,
      result: { items: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] }
    }));

    await expect(rollbackWorkerVersion({ ...validInput(), fetchImpl }))
      .rejects.toThrow(/not currently deployable/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('stops when Cloudflare rejects the version preflight request', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(apiResponse({
      success: false,
      errors: [{ message: 'permission denied' }]
    }, 403));

    await expect(rollbackWorkerVersion({ ...validInput(), fetchImpl }))
      .rejects.toThrow(/permission denied/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('fails verification if Cloudflare reports a different active version', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: { items: [{ id: versionId }] }
      }))
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: {
          id: deploymentId,
          versions: [{ version_id: versionId, percentage: 100 }]
        }
      }))
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: {
          id: deploymentId,
          versions: [{ version_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', percentage: 100 }]
        }
      }));

    await expect(rollbackWorkerVersion({ ...validInput(), fetchImpl }))
      .rejects.toThrow(/Rollback verification failed/);
  });

  it('fails closed when the create-deployment response is malformed', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: { items: [{ id: versionId }] }
      }))
      .mockResolvedValueOnce(apiResponse({
        success: true,
        result: { id: deploymentId, versions: [] }
      }));

    await expect(rollbackWorkerVersion({ ...validInput(), fetchImpl }))
      .rejects.toThrow(/Rollback verification failed/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
