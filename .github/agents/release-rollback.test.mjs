import test from 'node:test';
import assert from 'node:assert';
import { verifyRollbackSafety, executeRollback } from './release-rollback.mjs';

test('verifyRollbackSafety allows safe rollback when all conditions pass', () => {
  const context = {
    previousVersionValid: true,
    versionRetentionIntact: true,
    healthCheckPassed: true,
    hasDestructiveSchemaChange: false
  };
  const result = verifyRollbackSafety(context);
  assert.strictEqual(result.action, 'rollback_safe');
});

test('verifyRollbackSafety escalates when health check fails', () => {
  const context = {
    previousVersionValid: true,
    versionRetentionIntact: true,
    healthCheckPassed: false,
    hasDestructiveSchemaChange: false
  };
  const result = verifyRollbackSafety(context);
  assert.strictEqual(result.action, 'escalate');
  assert.ok(result.reason.includes('validation failed'));
});

test('verifyRollbackSafety escalates when destructive schema change is present', () => {
  const context = {
    previousVersionValid: true,
    versionRetentionIntact: true,
    healthCheckPassed: true,
    hasDestructiveSchemaChange: true
  };
  const result = verifyRollbackSafety(context);
  assert.strictEqual(result.action, 'escalate');
  assert.ok(result.reason.includes('Destructive schema'));
});

test('executeRollback throws error when safety check fails', () => {
  const context = {
    previousVersionValid: false,
    versionRetentionIntact: true,
    healthCheckPassed: true,
    hasDestructiveSchemaChange: false
  };
  assert.throws(() => {
    executeRollback(context);
  }, /Rollback aborted and escalated/);
});

test('executeRollback succeeds when safe rollback is verified', () => {
  const context = {
    previousVersionValid: true,
    versionRetentionIntact: true,
    healthCheckPassed: true,
    hasDestructiveSchemaChange: false
  };
  const res = executeRollback(context);
  assert.strictEqual(res.status, 'success');
});
