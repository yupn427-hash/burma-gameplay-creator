// Ratchet: strict tsc error count may only shrink. Baseline in
// scripts/strict-type-baseline.json; lower it whenever errors are fixed.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const baseline = JSON.parse(readFileSync(new URL("./strict-type-baseline.json", import.meta.url), "utf8"));
const run = spawnSync("./node_modules/.bin/tsc", ["--noEmit"], { encoding: "utf8" });
const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
const count = (output.match(/error TS\d+/g) ?? []).length;
console.log(`strict tsc errors: ${count} (baseline max ${baseline.maxErrors})`);
if (count > baseline.maxErrors) {
  console.error("Strict type errors increased. Fix them or, if intentional, raise the baseline with justification.");
  process.exit(1);
}
if (count < baseline.maxErrors) console.log("Below baseline — please lower maxErrors in scripts/strict-type-baseline.json.");
