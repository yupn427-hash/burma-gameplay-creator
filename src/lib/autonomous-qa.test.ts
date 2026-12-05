import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyCloudflareHealth, evaluateDeploymentHealth, runScheduledMaintenance, verifyCompletionEvidence } from './autonomous-qa';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Autonomous QA, Release Verification & Maintenance', () => {
  it('verifies a real successful HTTP health response and exact deployment version', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ status: 'ok', version: 'v2' }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await verifyCloudflareHealth('https://example.com/health', 'v2');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      new URL('https://example.com/health'),
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      }),
    );
    expect(res.healthy).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.version).toBe('v2');
    expect(res.error).toBeUndefined();
  });

  it('rejects a deployment version mismatch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ status: 'ok', version: 'v1' }),
    ));

    const result = await verifyCloudflareHealth('https://example.com/health', 'v2');

    expect(result.healthy).toBe(false);
    expect(result.version).toBe('v1');
    expect(result.error).toContain('does not match');
  });

  it('rejects non-success HTTP responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      Response.json({ status: 'ok', version: 'v2' }, { status: 503 }),
    ));

    const result = await verifyCloudflareHealth('https://example.com/health', 'v2');

    expect(result.healthy).toBe(false);
    expect(result.statusCode).toBe(503);
    expect(result.error).toContain('HTTP 503');
  });

  it('rejects successful non-200 responses such as HTTP 204', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(null, { status: 204 }),
    ));

    const result = await verifyCloudflareHealth('https://example.com/health', 'v2');

    expect(result.healthy).toBe(false);
    expect(result.statusCode).toBe(204);
    expect(result.error).toContain('expected HTTP 200');
  });

  it('rejects malformed and non-JSON health responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('<html>upstream error</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    ));

    const result = await verifyCloudflareHealth('https://example.com/health');

    expect(result.healthy).toBe(false);
    expect(result.statusCode).toBe(200);
    expect(result.error).toContain('non-JSON');
  });

  it('rejects an invalid health-check URL without making a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyCloudflareHealth('file:///etc/passwd');

    expect(result.healthy).toBe(false);
    expect(result.statusCode).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports network failures without treating them as healthy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));

    const result = await verifyCloudflareHealth('https://example.com/health');

    expect(result.healthy).toBe(false);
    expect(result.statusCode).toBe(0);
    expect(result.error).toBe('Health endpoint request failed.');
  });

  it('aborts requests that exceed the configured timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        }, { once: true });
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const resultPromise = verifyCloudflareHealth('https://example.com/health', undefined, 25);
    await vi.advanceTimersByTimeAsync(25);
    const result = await resultPromise;

    expect(result.healthy).toBe(false);
    expect(result.error).toBe('Health check timed out.');
  });

  it('evaluates deployment health failures and generates repair blockers', () => {
    const badRes = {
      healthy: false,
      statusCode: 500,
      version: 'v1',
      responseTimeMs: 120,
      timestamp: new Date().toISOString(),
      error: 'Internal Server Error'
    };
    const evalRes = evaluateDeploymentHealth(badRes);
    expect(evalRes.success).toBe(false);
    expect(evalRes.rollbackRequired).toBe(true);
    expect(evalRes.repairTask).toBeDefined();
    expect(evalRes.repairTask?.severity).toBe('blocker');
  });

  it('runs scheduled maintenance and flags failed deploys/flaky tests', () => {
    const report = runScheduledMaintenance({
      failedDeploysCount: 1,
      staleTasksCount: 2,
      flakyTestsCount: 1,
      dependencyRisksCount: 0
    });
    expect(report.failedDeploys).toBe(1);
    expect(report.repairTasksGenerated.length).toBe(2);
    expect(report.requiresRollback).toBe(true);
    expect(report.rollbackExecuted).toBe(false);
  });

  it('enforces completion evidence gates', () => {
    const incomplete = verifyCompletionEvidence({
      testsPassed: true,
      healthVerified: false,
      repairTasksResolved: true
    });
    expect(incomplete.complete).toBe(false);
    expect(incomplete.missingEvidence).toContain('Cloudflare deployment health & version verification evidence');

    const complete = verifyCompletionEvidence({
      testsPassed: true,
      healthVerified: true,
      repairTasksResolved: true
    });
    expect(complete.complete).toBe(true);
  });
});
