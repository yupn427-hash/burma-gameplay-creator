import { describe, it, expect } from 'vitest';
import {
  checkFailedDeploys,
  checkStaleTasks,
  checkFlakyTests,
  checkDependencyRisks,
  runScheduledMaintenance,
} from './maintenance-detector';

describe('Maintenance Detector', () => {
  it('detects failed deploys', () => {
    const result = checkFailedDeploys([{ status: 'failed', timestamp: '2026-01-01' }]);
    expect(result.status).toBe('error');
  });

  it('detects successful deploys', () => {
    const result = checkFailedDeploys([{ status: 'success', timestamp: '2026-01-01' }]);
    expect(result.status).toBe('success');
  });

  it('detects stale tasks', () => {
    const oldDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const result = checkStaleTasks([{ updated_at: oldDate, status: 'queued' }]);
    expect(result.status).toBe('warning');
  });

  it('detects flaky tests', () => {
    const result = checkFlakyTests([{ flaky: true }]);
    expect(result.status).toBe('warning');
  });

  it('detects dependency risks', () => {
    const result = checkDependencyRisks([{ vulnerable: true }]);
    expect(result.status).toBe('error');
  });

  it('runs full scheduled maintenance', () => {
    const results = runScheduledMaintenance({});
    expect(results).toHaveLength(4);
  });
});
