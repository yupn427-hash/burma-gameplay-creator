// Bundle-size budget for the built client assets (.output/public).
// Run after `bun run build`. Budgets have ~15% headroom over the
// 2027-01-01 baseline (total 1.56MB, JS 1.12MB, largest chunk 476KB);
// raise them deliberately in review, not silently.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = ".output/public";
const BUDGETS = {
  totalBytes: 1_800_000,
  totalJsBytes: 1_300_000,
  largestJsBytes: 950_000, // vite 8.4/rolldown 1.6 merges vendor chunks into index (877KB); total/JS budgets unchanged
};

let total = 0;
let totalJs = 0;
let largestJs = { path: "", size: 0 };
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else {
      const size = statSync(path).size;
      total += size;
      if (entry.name.endsWith(".js")) {
        totalJs += size;
        if (size > largestJs.size) largestJs = { path, size };
      }
    }
  }
}
try {
  walk(ROOT);
} catch {
  console.error(`No build output at ${ROOT} — run bun run build first.`);
  process.exit(1);
}
const fmt = (n) => `${(n / 1024).toFixed(0)}KB`;
console.log(`bundle: total ${fmt(total)} / ${fmt(BUDGETS.totalBytes)}, JS ${fmt(totalJs)} / ${fmt(BUDGETS.totalJsBytes)}, largest JS ${fmt(largestJs.size)} / ${fmt(BUDGETS.largestJsBytes)} (${largestJs.path})`);
let failed = false;
if (total > BUDGETS.totalBytes) { console.error("Total bundle budget exceeded"); failed = true; }
if (totalJs > BUDGETS.totalJsBytes) { console.error("Total JS budget exceeded"); failed = true; }
if (largestJs.size > BUDGETS.largestJsBytes) { console.error("Largest JS chunk budget exceeded — consider code-splitting"); failed = true; }
process.exit(failed ? 1 : 0);
