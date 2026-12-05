export interface HealthCheckResult {
  healthy: boolean;
  statusCode: number;
  version: string;
  responseTimeMs: number;
  timestamp: string;
  error?: string;
}

export interface RepairTask {
  id: string;
  title: string;
  severity: 'blocker' | 'high' | 'medium' | 'low';
  source: 'health_check' | 'test_regression' | 'flaky_test' | 'dependency_risk';
  createdAt: string;
  status: 'open' | 'resolved' | 'escalated';
}

export interface MaintenanceReport {
  timestamp: string;
  failedDeploys: number;
  staleTasks: number;
  flakyTests: number;
  dependencyRisks: number;
  repairTasksGenerated: RepairTask[];
  requiresRollback: boolean;
  rollbackExecuted: boolean;
}

export async function verifyCloudflareHealth(
  endpointUrl: string,
  expectedVersion?: string,
  timeoutMs = 5_000,
): Promise<HealthCheckResult> {
  const startedAt = Date.now();
  const finish = (result: Omit<HealthCheckResult, 'responseTimeMs' | 'timestamp'>): HealthCheckResult => ({
    ...result,
    responseTimeMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  });

  let endpoint: URL;
  try {
    endpoint = new URL(endpointUrl);
    if (
      (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') ||
      endpoint.username.length > 0 ||
      endpoint.password.length > 0
    ) {
      return finish({
        healthy: false,
        statusCode: 0,
        version: 'unknown',
        error: 'Health-check URL must use HTTP or HTTPS without embedded credentials.',
      });
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return finish({
        healthy: false,
        statusCode: 0,
        version: 'unknown',
        error: 'Health-check timeout must be a positive finite number.',
      });
    }
  } catch {
    return finish({
      healthy: false,
      statusCode: 0,
      version: 'unknown',
      error: 'Health-check URL is invalid.',
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    let payload: unknown;
    if (contentType.toLowerCase().includes('application/json')) {
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
    }

    const record =
      typeof payload === 'object' && payload !== null
        ? (payload as Record<string, unknown>)
        : undefined;
    const version = typeof record?.version === 'string' && record.version.trim().length > 0
      ? record.version
      : 'unknown';

    if (response.status !== 200) {
      return finish({
        healthy: false,
        statusCode: response.status,
        version,
        error: `Health endpoint returned HTTP ${response.status}; expected HTTP 200.`,
      });
    }

    if (!contentType.toLowerCase().includes('application/json') || !record) {
      return finish({
        healthy: false,
        statusCode: response.status,
        version: 'unknown',
        error: 'Health endpoint returned an invalid or non-JSON response.',
      });
    }

    if (record.status !== 'ok' || version === 'unknown') {
      return finish({
        healthy: false,
        statusCode: response.status,
        version,
        error: 'Health endpoint response is missing a valid status or version.',
      });
    }

    if (expectedVersion !== undefined && version !== expectedVersion) {
      return finish({
        healthy: false,
        statusCode: response.status,
        version,
        error: 'Deployment version does not match the expected version.',
      });
    }

    return finish({
      healthy: true,
      statusCode: response.status,
      version,
    });
  } catch {
    return finish({
      healthy: false,
      statusCode: 0,
      version: 'unknown',
      error: controller.signal.aborted
        ? 'Health check timed out.'
        : 'Health endpoint request failed.',
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function evaluateDeploymentHealth(result: HealthCheckResult): { success: boolean; repairTask?: RepairTask; rollbackRequired: boolean } {
  if (!result.healthy || result.statusCode !== 200) {
    const task: RepairTask = {
      id: `repair-${Date.now()}`,
      title: `Deployment health check failed: status ${result.statusCode} (${result.error || 'unknown error'})`,
      severity: 'blocker',
      source: 'health_check',
      createdAt: new Date().toISOString(),
      status: 'open'
    };
    return {
      success: false,
      repairTask: task,
      rollbackRequired: true
    };
  }
  return { success: true, rollbackRequired: false };
}

export function runScheduledMaintenance(metrics: {
  failedDeploysCount: number;
  staleTasksCount: number;
  flakyTestsCount: number;
  dependencyRisksCount: number;
}): MaintenanceReport {
  const repairTasks: RepairTask[] = [];
  if (metrics.failedDeploysCount > 0) {
    repairTasks.push({
      id: `maint-deploy-${Date.now()}`,
      title: `Detected ${metrics.failedDeploysCount} failed deploy(s)`,
      severity: 'blocker',
      source: 'health_check',
      createdAt: new Date().toISOString(),
      status: 'open'
    });
  }
  if (metrics.flakyTestsCount > 0) {
    repairTasks.push({
      id: `maint-flaky-${Date.now()}`,
      title: `Detected ${metrics.flakyTestsCount} flaky test(s)`,
      severity: 'medium',
      source: 'flaky_test',
      createdAt: new Date().toISOString(),
      status: 'open'
    });
  }

  const requiresRollback = metrics.failedDeploysCount > 0;
  const rollbackExecuted = false;

  return {
    timestamp: new Date().toISOString(),
    failedDeploys: metrics.failedDeploysCount,
    staleTasks: metrics.staleTasksCount,
    flakyTests: metrics.flakyTestsCount,
    dependencyRisks: metrics.dependencyRisksCount,
    repairTasksGenerated: repairTasks,
    requiresRollback,
    rollbackExecuted
  };
}

export function verifyCompletionEvidence(evidence: {
  testsPassed: boolean;
  healthVerified: boolean;
  repairTasksResolved: boolean;
}): { complete: boolean; missingEvidence: string[] } {
  const missing: string[] = [];
  if (!evidence.testsPassed) missing.push('Feature acceptance criteria test execution evidence');
  if (!evidence.healthVerified) missing.push('Cloudflare deployment health & version verification evidence');
  if (!evidence.repairTasksResolved) missing.push('Open repair tasks or blockers resolution evidence');
  return {
    complete: missing.length === 0,
    missingEvidence: missing
  };
}
