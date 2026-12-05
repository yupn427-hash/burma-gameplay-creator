# Browser E2E

These tests use Playwright against the local Vite dev server. They do not call paid AI APIs and they do not write production data. The failed-login case stubs `auth/v1` in the browser.

```bash
bun install
bunx playwright install chromium
bun run test:e2e
```

`test:e2e` starts the app on `127.0.0.1:5199`. HTML report, trace, screenshot, and video are kept when a test fails (`playwright-report/`, `test-results/`).

The GitHub Actions workflow `.github/workflows/e2e.yml` runs only on manual dispatch or a pull request to `main`. It is intentionally not triggered by pushing this branch, so it does not spend Actions minutes until you choose to run it.
