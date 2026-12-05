import test from 'node:test';
import assert from 'node:assert';
import { deployToCloudflare, runValidationGates } from './release-agent.mjs';

test('release agent exports validation and deployment functions', () => {
  assert.strictEqual(typeof runValidationGates, 'function');
  assert.strictEqual(typeof deployToCloudflare, 'function');
});
