export type BenchmarkExpectation = { exactKeys?: string[]; requiredStringPaths?: string[]; exactArrayLengths?: Record<string, number>; mustInclude?: string[]; forbiddenText?: string[]; requiredScript?: "my" | "en" };
export type BenchmarkCase = { id: string; category: string; prompt: string; expectation: BenchmarkExpectation };
export function scoreBenchmarkOutput(raw: string, expectation: BenchmarkExpectation) {
  const checks: { name: string; passed: boolean; detail?: string }[] = [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); checks.push({ name: "valid-json", passed: true }); }
  catch { return { score:  0, passed: false, checks: [{ name: "valid-json", passed: false }] }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { score: 0, passed: false, checks: [...checks, { name: "json-object", passed: false }] };
  checks.push({ name: "json-object", passed: true });
  const readPath = (path: string) => path.split(".").reduce<unknown>((value, key) => value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined, parsed);
  if (expectation.exactKeys) { const a = Object.keys(parsed).sort(); const e = [...expectation.exactKeys].sort(); checks.push({ name: "exact-keys", passed: a.length === e.length && a.every((v, i) => v === e[i]) }); }
  for (const path of expectation.requiredStringPaths ?? []) { const value = readPath(path); checks.push({ name: `required-string:${path}`, passed: typeof value === "string" && value.trim().length > 0 }); }
  for (const [path, length] of Object.entries(expectation.exactArrayLengths ?? {})) { const value = readPath(path); checks.push({ name: `array-length:${path}`, passed: Array.isArray(value) && value.length === length }); }
  if (expectation.requiredScript) { const my = Array.from(raw).some(c => { const p = c.codePointAt(0) ?? 0; return p >= 0x1000 && p <= 0x109f; }); checks.push({ name: `language-script:${expectation.requiredScript}`, passed: expectation.requiredScript === "my" ? my : !my, detail: "Script check only; it does not assess language quality." }); }
  for (const phrase of expectation.mustInclude ?? []) checks.push({ name: `must-include:${phrase}`, passed: raw.toLocaleLowerCase().includes(phrase.toLocaleLowerCase()) });
  for (const phrase of expectation.forbiddenText ?? []) checks.push({ name: `forbidden:${phrase}`, passed: !raw.toLocaleLowerCase().includes(phrase.toLocaleLowerCase()) });
  const passed = checks.every(c => c.passed);
  return { score: checks.length ? Math.round(checks.filter(c => c.passed).length / checks.length * 100) : 100, passed, checks };
}
