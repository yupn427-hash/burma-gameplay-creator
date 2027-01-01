
export type TrustedWebSource = { title: string; url: string; publishedAt?: string; snippet?: string };

/** Keep citations strictly limited to HTTPS sources actually returned by retrieval. */
export function selectTrustedWebSources(sources: unknown): TrustedWebSource[] {
  if (!Array.isArray(sources)) return [];
  const seen = new Set<string>();
  const trusted: TrustedWebSource[] = [];
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const item = source as Record<string, unknown>;
    if (typeof item['title'] !== "string" || typeof item['url'] !== "string") continue;
    const title = item['title'].trim().slice(0, 240);
    const url = item['url'].trim();
    if (!title || !url || url.length > 2048) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) continue;
    } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    const rawPublishedAt = typeof item['publishedAt'] === "string" ? item['publishedAt'].trim() : "";
    const datePrefix = rawPublishedAt.slice(0, 10);
    const dateValue = new Date(datePrefix + "T00:00:00.000Z");
    const publishedAt = /^\d{4}-\d{2}-\d{2}$/.test(datePrefix)
      && Number.isFinite(dateValue.getTime())
      && dateValue.toISOString().slice(0, 10) === datePrefix
      ? datePrefix
      : undefined;
    const snippet = typeof item['snippet'] === "string" ? item['snippet'].trim().slice(0, 1200) : undefined;
    trusted.push({ title, url, ...(publishedAt ? { publishedAt } : {}), ...(snippet ? { snippet } : {}) });
    if (trusted.length === 8) break;
  }
  return trusted;
}

export type AiOutputExpectation = {
  requiredKeys?: string[];
  exactKeys?: string[];
  requiredStringPaths?: string[];
  exactArrayLengths?: Record<string, number>;
  mustInclude?: string[];
  forbiddenText?: string[];
  requiredScript?: "my" | "en";
};

export function validateJsonSchema(value: unknown, schema: Record<string, unknown>): string[] {
  const errors: string[] = [];

  const matchesType = (item: unknown, type: unknown): boolean => {
    const types = Array.isArray(type) ? type : [type];
    return types.some((candidate) => {
      if (candidate === "object") return item !== null && typeof item === "object" && !Array.isArray(item);
      if (candidate === "array") return Array.isArray(item);
      if (candidate === "integer") return typeof item === "number" && Number.isInteger(item);
      if (candidate === "number") return typeof item === "number" && Number.isFinite(item);
      if (candidate === "null") return item === null;
      if (candidate === "string" || candidate === "boolean") return typeof item === candidate;
      return true;
    });
  };

  const visit = (item: unknown, rule: Record<string, unknown>, path: string): void => {
    if (rule['type'] !== undefined && !matchesType(item, rule['type'])) {
      errors.push(`${path}: expected ${Array.isArray(rule['type']) ? rule['type'].join("|") : String(rule['type'])}`);
      return;
    }
    if (Array.isArray(rule['enum']) && !rule['enum'].some((allowed) => Object.is(allowed, item))) {
      errors.push(`${path}: value is not in enum`);
    }
    if (Object.prototype.hasOwnProperty.call(rule, "const") && !Object.is(rule['const'], item)) {
      errors.push(`${path}: value does not match const`);
    }

    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      const objectValue = item as Record<string, unknown>;
      const properties = (rule['properties'] && typeof rule['properties'] === "object")
        ? rule['properties'] as Record<string, unknown> : {};
      for (const required of Array.isArray(rule['required']) ? rule['required'] : []) {
        if (typeof required === "string" && !Object.prototype.hasOwnProperty.call(objectValue, required)) {
          errors.push(`${path}.${required}: required property is missing`);
        }
      }
      for (const [key, child] of Object.entries(objectValue)) {
        if (Object.prototype.hasOwnProperty.call(properties, key)) {
          const childRule = properties[key];
          if (childRule && typeof childRule === "object") visit(child, childRule as Record<string, unknown>, `${path}.${key}`);
        } else if (rule['additionalProperties'] === false) {
          errors.push(`${path}.${key}: unexpected property`);
        } else if (rule['additionalProperties'] && typeof rule['additionalProperties'] === "object") {
          visit(child, rule['additionalProperties'] as Record<string, unknown>, `${path}.${key}`);
        }
      }
    }

    if (Array.isArray(item)) {
      if (typeof rule['minItems'] === "number" && item.length < rule['minItems']) errors.push(`${path}: fewer than ${rule['minItems']} items`);
      if (typeof rule['maxItems'] === "number" && item.length > rule['maxItems']) errors.push(`${path}: more than ${rule['maxItems']} items`);
      if (rule['items'] && typeof rule['items'] === "object") {
        item.forEach((child, index) => visit(child, rule['items'] as Record<string, unknown>, `${path}[${index}]`));
      }
    }

    if (typeof item === "string") {
      if (typeof rule['minLength'] === "number" && item.length < rule['minLength']) errors.push(`${path}: string is too short`);
      if (typeof rule['maxLength'] === "number" && item.length > rule['maxLength']) errors.push(`${path}: string is too long`);
      if (typeof rule['pattern'] === "string") {
        try { if (!new RegExp(rule['pattern']).test(item)) errors.push(`${path}: string does not match pattern`); }
        catch { errors.push(`${path}: schema contains an invalid pattern`); }
      }
    }

    if (typeof item === "number") {
      if (typeof rule['minimum'] === "number" && item < rule['minimum']) errors.push(`${path}: number is below minimum`);
      if (typeof rule['maximum'] === "number" && item > rule['maximum']) errors.push(`${path}: number is above maximum`);
    }

    if (Array.isArray(rule['anyOf'])) {
      const alternatives = rule['anyOf'].filter((candidate) => candidate && typeof candidate === "object") as Record<string, unknown>[];
      if (alternatives.length && !alternatives.some((candidate) => validateJsonSchema(item, candidate).length === 0)) {
        errors.push(`${path}: no anyOf schema matched`);
      }
    }
    if (Array.isArray(rule['allOf'])) {
      for (const candidate of rule['allOf']) {
        if (candidate && typeof candidate === "object") visit(item, candidate as Record<string, unknown>, path);
      }
    }
  };

  visit(value, schema, "$");
  return errors;
}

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
