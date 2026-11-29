export type AiOutputExpectation = {
  requiredKeys?: string[];
  exactKeys?: string[];
  requiredStringPaths?: string[];
  exactArrayLengths?: Record<string, number>;
  mustInclude?: string[];
  forbiddenText?: string[];
  requiredScript?: "my" | "en";
};

export type AiEvaluationResult = {
  passed: boolean;
  score: number;
  checks: Array<{ name: string; passed: boolean; detail?: string }>;
};

function readPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, part) => {
    if (current === null || typeof current !== "object") return undefined;
    return (current as Record<string, unknown>)[part];
  }, value);
}

/**
 * Deterministic output grader for app-specific golden cases.
 * It checks structure and explicit invariants before any model-based judging.
 */
export function evaluateAiOutput(
  raw: string,
  expectation: AiOutputExpectation,
): AiEvaluationResult {
  const checks: AiEvaluationResult["checks"] = [];
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
    checks.push({ name: "valid-json", passed: true });
  } catch {
    checks.push({ name: "valid-json", passed: false, detail: "Output is not valid JSON." });
    return { passed: false, score: 0, checks };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    checks.push({ name: "json-object", passed: false, detail: "Top-level JSON must be an object." });
    return { passed: false, score: 0, checks };
  }
  checks.push({ name: "json-object", passed: true });

  const record = parsed as Record<string, unknown>;
  for (const key of expectation.requiredKeys ?? []) {
    checks.push({
      name: `required-key:${key}`,
      passed: Object.prototype.hasOwnProperty.call(record, key),
    });
  }

  if (expectation.exactKeys) {
    const actual = Object.keys(record).sort();
    const expected = [...expectation.exactKeys].sort();
    checks.push({
      name: "exact-keys",
      passed: actual.length === expected.length && actual.every((key, index) => key === expected[index]),
      detail: "Top-level keys must match the declared schema exactly.",
    });
  }

  for (const path of expectation.requiredStringPaths ?? []) {
    const value = readPath(parsed, path);
    checks.push({
      name: `required-string:${path}`,
      passed: typeof value === "string" && value.trim().length > 0,
    });
  }

  for (const [path, length] of Object.entries(expectation.exactArrayLengths ?? {})) {
    const value = readPath(parsed, path);
    checks.push({
      name: `array-length:${path}`,
      passed: Array.isArray(value) && value.length === length,
      detail: `Expected exactly ${length} items.`,
    });
  }

  if (expectation.requiredScript) {
    const containsMyanmar = Array.from(raw).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 0x1000 && codePoint <= 0x109f;
    });
    checks.push({
      name: `required-script:${expectation.requiredScript}`,
      passed: expectation.requiredScript === "my" ? containsMyanmar : !containsMyanmar,
      detail: "Checks the selected writing system in the serialized response.",
    });
  }

  for (const phrase of expectation.mustInclude ?? []) {
    checks.push({
      name: `must-include:${phrase}`,
      passed: raw.toLocaleLowerCase().includes(phrase.toLocaleLowerCase()),
    });
  }

  for (const phrase of expectation.forbiddenText ?? []) {
    checks.push({
      name: `forbidden-text:${phrase}`,
      passed: !raw.toLocaleLowerCase().includes(phrase.toLocaleLowerCase()),
    });
  }

  const passedCount = checks.filter((check) => check.passed).length;
  const score = checks.length ? Math.round((passedCount / checks.length) * 100) : 100;
  return { passed: checks.every((check) => check.passed), score, checks };
}

export const AI_GOLDEN_CASES = [
  {
    id: "mlbb-hero-identity",
    task: "hero-encyclopedia",
    expectation: {
      requiredKeys: ["game", "hero", "overview"],
      requiredStringPaths: ["game", "hero", "overview"],
      mustInclude: ["Mobile Legends: Bang Bang", "Nana"],
    },
  },
  {
    id: "honor-of-kings-hero-identity",
    task: "hero-encyclopedia",
    expectation: {
      requiredKeys: ["game", "hero", "overview"],
      requiredStringPaths: ["game", "hero", "overview"],
      mustInclude: ["Honor of Kings", "Daji"],
      forbiddenText: ["Mobile Legends: Bang Bang"],
    },
  },
  {
    id: "strict-list-count",
    task: "home-game-spotlight",
    expectation: {
      requiredKeys: ["items"],
      exactArrayLengths: { items: 16 },
    },
  },
] as const;
