import { execSync } from 'child_process';

export function runValidationGates() {
  try {
    execSync('npm run lint', { stdio: 'pipe' });
    execSync('npm run test', { stdio: 'pipe' });
    execSync('npx tsc --noEmit', { stdio: 'pipe' });
    return true;
  } catch (error) {
    console.error('Validation gates failed:', error.message);
    return false;
  }
}

export function deployToCloudflare(options = { dryRun: false }) {
  if (!runValidationGates()) {
    throw new Error('Deployment aborted: validation gates (lint, test, type-check) did not pass.');
  }

  if (options.dryRun) {
    console.log('Dry run: validation gates passed. Skipping actual Cloudflare deployment execution.');
    return true;
  }

  console.log('Validation gates passed. Deploying through existing Cloudflare Workers pipeline...');
  execSync('node scripts/build-cloudflare.mjs', { stdio: 'inherit' });
  return true;
}
