import test from "node:test";
import assert from "node:assert/strict";
import { scanAddedLines } from "./agent-security-scan.mjs";

test("ignores removed lines and diff metadata", () => {
  const report = scanAddedLines([
    "--- a/src/example.ts",
    "+++ b/src/example.ts",
    "@@ -1 +1 @@",
    "-const token = \"old-secret-value-123456\";",
    "+export const safe = true;",
  ].join("\n"));
  assert.equal(report.gate, "PASS");
  assert.deepEqual(report.findings, []);
});

test("blocks hardcoded private keys and known token formats", () => {
  const key = "AIza" + "A".repeat(35);
  const report = scanAddedLines([
    "+++ b/src/config.ts",
    "@@ -0,0 +1,2 @@",
    "+const privateKey = \"" + "-----BEGIN " + "PRIVATE KEY-----" + "\";",
    "+const apiKey = \"" + key + "\";",
  ].join("\n"));
  assert.equal(report.gate, "BLOCK");
  assert.equal(report.findings.length, 2);
  assert.ok(report.findings.every((item) => item.severity === "critical"));
  assert.ok(report.findings.every((item) => !item.evidence.includes("PRIVATE KEY") && !item.evidence.includes(key)));
});

test("blocks dangerous dynamic execution and HTML injection patterns", () => {
  const dynamicEval = "ev" + "al(";
  const htmlWrite = "inner" + "HTML =";
  const report = scanAddedLines([
    "+++ b/src/unsafe.ts",
    "@@ -0,0 +1,2 @@",
    "+const result = " + dynamicEval + "input);",
    "+element." + htmlWrite + " userContent;",
  ].join("\n"));
  assert.equal(report.gate, "BLOCK");
  assert.equal(report.findings.length, 2);
});

test("allows normal application code without suspicious patterns", () => {
  const report = scanAddedLines([
    "+++ b/src/feature.ts",
    "@@ -0,0 +1,3 @@",
    "+export function sum(left: number, right: number): number {",
    "+  return left + right;",
    "+}",
  ].join("\n"));
  assert.equal(report.gate, "PASS");
  assert.deepEqual(report.findings, []);
});

test("rejects malformed scan input", () => {
  assert.throws(() => scanAddedLines(null), /unified diff string/);
});
