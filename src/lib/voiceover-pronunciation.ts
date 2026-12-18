export const VOICEOVER_PRONUNCIATION_DICTIONARY_KEY = "bgc-voiceover-pronunciation-v1";
export const MAX_VOICEOVER_PRONUNCIATION_ENTRIES = 100;

export type VoiceoverPronunciationEntry = {
  source: string;
  spoken: string;
};

export type VoiceoverPronunciationDictionary = {
  entries: VoiceoverPronunciationEntry[];
  errors: string[];
};

export type VoiceoverPronunciationResult = {
  text: string;
  replacements: Array<VoiceoverPronunciationEntry & { count: number }>;
};

/**
 * Parse the creator's reusable, device-local pronunciation dictionary.
 * Each non-empty line must use: original text => text to speak.
 */
export function parseVoiceoverPronunciationDictionary(raw: string): VoiceoverPronunciationDictionary {
  const errors: string[] = [];
  const entries: VoiceoverPronunciationEntry[] = [];
  const seen = new Set<string>();
  const lines = raw.split(/\r?\n/);

  if (lines.length > MAX_VOICEOVER_PRONUNCIATION_ENTRIES) {
    errors.push(`Dictionary supports at most ${MAX_VOICEOVER_PRONUNCIATION_ENTRIES} lines.`);
  }

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (!line) continue;

    const separator = line.indexOf("=>");
    if (separator < 0) {
      errors.push(`Line ${index + 1}: use "original => spoken form".`);
      continue;
    }

    const source = line.slice(0, separator).trim();
    const spoken = line.slice(separator + 2).trim();
    if (!source || source.length > 80 || !spoken || spoken.length > 100) {
      errors.push(`Line ${index + 1}: original text must be 1–80 characters and spoken form 1–100 characters.`);
      continue;
    }
    if (/[\r\n]/u.test(source) || /[\r\n]/u.test(spoken)) {
      errors.push(`Line ${index + 1}: each entry must fit on one line.`);
      continue;
    }

    const normalized = source.toLowerCase();
    if (seen.has(normalized)) {
      errors.push(`Line ${index + 1}: duplicate original text "${source}".`);
      continue;
    }
    seen.add(normalized);
    entries.push({ source, spoken });
  }

  entries.sort((left, right) => right.source.length - left.source.length);
  return { entries, errors };
}

/**
 * Replace dictionary terms in a single pass so replacement text is never
 * processed again. Unicode letter/number boundaries prevent partial-word
 * substitutions, and the source script remains untouched.
 */
export function applyVoiceoverPronunciationDictionary(
  sourceText: string,
  entries: VoiceoverPronunciationEntry[],
): VoiceoverPronunciationResult {
  if (!sourceText || entries.length === 0) {
    return { text: sourceText, replacements: [] };
  }

  const lookup = new Map(entries.map((entry) => [entry.source.toLowerCase(), entry]));
  const alternatives = [...entries]
    .sort((left, right) => right.source.length - left.source.length)
    .map((entry) => entry.source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const matcher = new RegExp(`(^|[^\\p{L}\\p{N}_])(${alternatives})(?=$|[^\\p{L}\\p{N}_])`, "giu");
  const counts = new Map<string, number>();

  const text = sourceText.replace(matcher, (match, prefix: string, matchedSource: string) => {
    const entry = lookup.get(matchedSource.toLowerCase());
    if (!entry) return match;
    const key = entry.source.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return `${prefix}${entry.spoken}`;
  });

  const replacements = entries
    .filter((entry) => (counts.get(entry.source.toLowerCase()) ?? 0) > 0)
    .map((entry) => ({
      ...entry,
      count: counts.get(entry.source.toLowerCase()) ?? 0,
    }));

  return { text, replacements };
}
