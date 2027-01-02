/**
 * Honor of Kings hero fact packs and deterministic guide-script compiler.
 *
 * This module is intentionally pure: it performs no I/O, calls no AI or
 * network service, and never invents hero facts at compile time. A script is
 * assembled only from the supplied {@link HeroFactPack} plus fixed,
 * archetype-specific phrasing templates. Selection between template variants
 * is seeded deterministically from the hero id (and optional caller seed /
 * variant), so the same pack and options always produce the same script.
 *
 * AI assistance is deliberately constrained to a small "delta": an AI may
 * replace the hook and/or supply a transition line, but fact-bearing
 * segments (combo, rotation, teamfight, mistake, final tip) are locked and
 * can never be rewritten through {@link applyAiDelta}.
 */

export const HERO_FACT_PACK_SCRIPT_VERSION = 1;

export type HeroLane = "mid" | "clash" | "farm" | "jungle" | "roam";

export type HeroRole = "mage" | "assassin" | "marksman" | "fighter" | "tank" | "support";

/**
 * Playstyle archetype. The compiler varies its phrasing templates by
 * archetype, so two heroes with different archetypes do not read like the
 * same guide with the name swapped.
 */
export type HeroArchetype =
  "mobile-burst" | "poke-control" | "combo-burst" | "sustain" | "frontline" | "utility";

export type HeroStrongPhase = "early" | "early-to-mid" | "mid" | "mid-to-late" | "late";

/**
 * The verified facts for one hero. Every field is a fact the compiler and
 * validator can reference by a stable fact id (see {@link getFactPackFactIds}).
 *
 * Text conventions used by the compiler:
 * - `combo` is the exact step sequence, e.g.
 *   "Skill 2 + Ultimate + dash ×2 + Skill 1 + dash ×3".
 * - `playstyle` is a noun phrase completing "X is ...".
 * - `rotation` / `teamfight` are verb phrases completing
 *   "For rotations, ..." / "In teamfights, ...".
 * - `buildDirection` is a noun phrase completing "build toward ...".
 * - `strengths` / `weaknesses` / `counters` are short noun or gerund phrases.
 */
export type HeroFactPack = {
  heroId: string;
  name: string;
  role: HeroRole;
  lane: HeroLane;
  archetype: HeroArchetype;
  combo: string;
  playstyle: string;
  rotation: string;
  teamfight: string;
  buildDirection: string;
  counters: readonly string[];
  strengths: readonly string[];
  weaknesses: readonly string[];
  strongPhase: HeroStrongPhase;
};

/** Field names of a fact pack that can be referenced by a fact id. */
export type HeroFactField =
  | "name"
  | "role"
  | "lane"
  | "archetype"
  | "combo"
  | "playstyle"
  | "rotation"
  | "teamfight"
  | "buildDirection"
  | "counters"
  | "strengths"
  | "weaknesses"
  | "strongPhase";

const FACT_FIELDS: readonly HeroFactField[] = [
  "name",
  "role",
  "lane",
  "archetype",
  "combo",
  "playstyle",
  "rotation",
  "teamfight",
  "buildDirection",
  "counters",
  "strengths",
  "weaknesses",
  "strongPhase",
];

/** Stable fact id for one field of one hero, e.g. "shangguan.combo". */
export function factId(pack: Pick<HeroFactPack, "heroId">, field: HeroFactField): string {
  return `${pack.heroId}.${field}`;
}

/** Every fact id that is valid to reference for this pack. */
export function getFactPackFactIds(pack: HeroFactPack): string[] {
  return FACT_FIELDS.map((field) => factId(pack, field));
}

// ---------------------------------------------------------------------------
// Seed fact packs
// ---------------------------------------------------------------------------

function freezePack(pack: HeroFactPack): HeroFactPack {
  Object.freeze(pack.counters);
  Object.freeze(pack.strengths);
  Object.freeze(pack.weaknesses);
  return Object.freeze(pack);
}

export const SHANGGUAN_FACT_PACK: HeroFactPack = freezePack({
  heroId: "shangguan",
  name: "Shangguan",
  role: "mage",
  lane: "mid",
  archetype: "mobile-burst",
  combo: "Skill 2 + Ultimate + dash ×2 + Skill 1 + dash ×3",
  playstyle:
    "a mobile burst mage who dives in after key crowd control is spent, deletes a squishy target, and dashes back out",
  rotation:
    "clear mid fast, then move with your jungler to the side lane where your ultimate can turn a skirmish early",
  teamfight:
    "wait on the flank until enemy crowd control is used, dive the back line, and exit along your dash path",
  buildDirection:
    "magic burst and cooldown reduction, so the combo deletes a carry and returns quickly",
  counters: [
    "hard crowd control that stops the dash combo",
    "tanky front lines that survive the burst",
    "point-and-click lockdown",
  ],
  strengths: ["extreme dash mobility", "high single-target burst", "strong skirmish snowballing"],
  weaknesses: [
    "diving in before enemy crowd control is used",
    "missing a dash and losing the combo's momentum",
    "staying in the fight after the burst instead of dashing out",
  ],
  strongPhase: "mid",
});

export const XIAO_QIAO_FACT_PACK: HeroFactPack = freezePack({
  heroId: "xiao-qiao",
  name: "Xiao Qiao",
  role: "mage",
  lane: "mid",
  archetype: "poke-control",
  combo: "Skill 2 knock-up + Skill 1 fan + Ultimate",
  playstyle:
    "a long-range poke and control mage who chips enemies from safety and commits her ultimate only once enemies are grouped",
  rotation:
    "clear from max range, rotate early to river or objective, and hold the choke with your knock-up",
  teamfight:
    "stay at max range behind your front line, save the knock-up for divers, and ult when enemies are grouped",
  buildDirection:
    "magic power and cooldown reduction for constant poke, plus defense against divers",
  counters: [
    "assassins and divers who reach her before the knock-up lands",
    "hard engage that forces her to fight at close range",
    "mobile heroes who sidestep the fan and knock-up",
  ],
  strengths: ["long-range poke", "area knock-up control", "fast, safe wave clear"],
  weaknesses: [
    "standing still at close range with no dash to escape",
    "wasting the knock-up on poke and having nothing left for divers",
    "using the ultimate before enemies are grouped or committed",
  ],
  strongPhase: "mid-to-late",
});

export const ANGELA_FACT_PACK: HeroFactPack = freezePack({
  heroId: "angela",
  name: "Angela",
  role: "mage",
  lane: "mid",
  archetype: "combo-burst",
  combo: "Skill 2 stun + Skill 1 + Ultimate beam",
  playstyle:
    "an ambush burst mage who deletes one target from a bush with a landed stun into a full beam",
  rotation:
    "clear the wave, then hide in the river bush on the enemy mid's rotation path and punish them for rotating alone",
  teamfight:
    "stay behind your front line or on a flank bush, stun the priority target, and channel the beam from a safe angle",
  buildDirection:
    "raw magic burst and penetration, so one landed stun combo removes a squishy target",
  counters: [
    "mobile heroes who dodge the stun",
    "divers who interrupt the beam channel",
    "spell shields that block the stun",
  ],
  strengths: [
    "one-combo single-target burst",
    "a hard stun that sets up the whole kit",
    "deadly bush ambushes on rotation paths",
  ],
  weaknesses: [
    "throwing the ultimate before the stun lands",
    "channeling the beam in the open where divers can reach her",
    "face-checking bushes with no escape skill",
  ],
  strongPhase: "early-to-mid",
});

/** All seed fact packs shipped with this module. */
export const HERO_FACT_PACKS: readonly HeroFactPack[] = Object.freeze([
  SHANGGUAN_FACT_PACK,
  XIAO_QIAO_FACT_PACK,
  ANGELA_FACT_PACK,
]);

function normalizeLookupKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Look up a seed pack by hero id or display name, ignoring case, spacing and
 * punctuation ("Xiao Qiao", "xiao-qiao" and "XIAOQIAO"-style variants of the
 * id all resolve the same way the id normalizes).
 */
export function getHeroFactPack(heroIdOrName: string): HeroFactPack | undefined {
  const key = normalizeLookupKey(heroIdOrName);
  if (!key) return undefined;
  return HERO_FACT_PACKS.find(
    (pack) => normalizeLookupKey(pack.heroId) === key || normalizeLookupKey(pack.name) === key,
  );
}

// ---------------------------------------------------------------------------
// Deterministic seeded randomness
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit hash of a string. Stable across runs and platforms. */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function hashHex(value: string): string {
  return hashString(value).toString(16).padStart(8, "0");
}

/** mulberry32 PRNG: tiny, fast and fully deterministic for a given seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rng: () => number): T {
  const index = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[index] as T;
}

// ---------------------------------------------------------------------------
// Script compilation
// ---------------------------------------------------------------------------

export type HeroScriptSegmentKind =
  "hook" | "combo" | "rotation" | "teamfight" | "mistake" | "finalTip" | "transition";

/** Segment kinds the compiler always produces, in order. */
export const COMPILED_SEGMENT_KINDS: readonly HeroScriptSegmentKind[] = [
  "hook",
  "combo",
  "rotation",
  "teamfight",
  "mistake",
  "finalTip",
];

/** Segment kinds an AI delta is allowed to replace. Everything else is locked. */
export const AI_REPLACEABLE_SEGMENT_KINDS: readonly HeroScriptSegmentKind[] = [
  "hook",
  "transition",
];

export type HeroScriptSegment = {
  id: string;
  kind: HeroScriptSegmentKind;
  text: string;
  /** Fact ids (see {@link getFactPackFactIds}) this segment is sourced from. */
  factIds: readonly string[];
  /** Locked segments carry facts and cannot be rewritten by an AI delta. */
  locked: boolean;
};

export type CompiledHeroScript = {
  heroId: string;
  heroName: string;
  archetype: HeroArchetype;
  /** The seed string the template selection was derived from. */
  seed: string;
  cacheKey: string;
  segments: readonly HeroScriptSegment[];
  /** All segment texts joined with single spaces, ready to narrate. */
  text: string;
  wordCount: number;
};

export type CompileHeroScriptOptions = {
  /**
   * Extra seed material. The hero id is always part of the seed, so two
   * heroes given the same caller seed still select variants independently.
   */
  seed?: string | number;
  /** Deterministic variant number; changing it re-rolls template selection. */
  variant?: number;
};

function capitalize(value: string): string {
  return value.length === 0 ? value : value.charAt(0).toUpperCase() + value.slice(1);
}

function sentence(value: string): string {
  const trimmed = value.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

const STRONG_PHASE_LABEL: Record<HeroStrongPhase, string> = {
  early: "early game",
  "early-to-mid": "early-to-mid game",
  mid: "mid game",
  "mid-to-late": "mid-to-late game",
  late: "late game",
};

type ArchetypeTemplates = {
  hooks: readonly ((pack: HeroFactPack) => string)[];
  comboCues: readonly string[];
  mistakes: readonly ((weakness: string) => string)[];
  finalTips: readonly ((pack: HeroFactPack, strength: string) => string)[];
};

const GENERIC_TEMPLATES: ArchetypeTemplates = {
  hooks: [
    (pack) => `${pack.name} is ${pack.playstyle}. Play to that identity and the wins follow.`,
    (pack) => `Most players misuse ${pack.name}. Remember: ${pack.name} is ${pack.playstyle}.`,
    (pack) => `Here is how ${pack.name} actually wins games: ${pack.name} is ${pack.playstyle}.`,
  ],
  comboCues: [
    "Practice the sequence until it is muscle memory, then only start it on a target you can finish.",
    "Do not force it into a full-health front line; wait for the right target and the right moment.",
  ],
  mistakes: [
    (weakness) => `The mistake that throws games is ${weakness}.`,
    (weakness) => `Stop ${weakness} — that is how this hero feeds.`,
  ],
  finalTips: [
    (pack, strength) =>
      `Final tip: you are strongest in the ${STRONG_PHASE_LABEL[pack.strongPhase]}, so play around your ${strength} and build toward ${pack.buildDirection}.`,
    (pack, strength) =>
      `Remember the plan: force fights in the ${STRONG_PHASE_LABEL[pack.strongPhase]}, lean on your ${strength}, and build toward ${pack.buildDirection}.`,
  ],
};

const ARCHETYPE_TEMPLATES: Partial<Record<HeroArchetype, ArchetypeTemplates>> = {
  "mobile-burst": {
    hooks: [
      (pack) => `Stop playing ${pack.name} like a normal mage. ${pack.name} is ${pack.playstyle}.`,
      (pack) =>
        `${pack.name} does not poke and wait — ${pack.name} is ${pack.playstyle}. One clean entry decides the fight.`,
      (pack) =>
        `If your ${pack.name} dives die instantly, your timing is wrong. ${pack.name} is ${pack.playstyle}.`,
    ],
    comboCues: [
      "Only start when your dash path in and out is clear, and the enemy crowd control is already spent.",
      "Commit the full sequence in one motion; hesitating mid-dash is how you get caught.",
    ],
    mistakes: [
      (weakness) => `The dive that throws the game is ${weakness}.`,
      (weakness) => `Your number one death is ${weakness}. Fix that first.`,
    ],
    finalTips: [
      (pack, strength) =>
        `Final tip: hunt in the ${STRONG_PHASE_LABEL[pack.strongPhase]}, lean on your ${strength}, and build toward ${pack.buildDirection}.`,
      (pack, strength) =>
        `Snowball the ${STRONG_PHASE_LABEL[pack.strongPhase]} with your ${strength}, and build toward ${pack.buildDirection}.`,
    ],
  },
  "poke-control": {
    hooks: [
      (pack) => `${pack.name} wins by never being reachable. ${pack.name} is ${pack.playstyle}.`,
      (pack) => `Range is your armor on ${pack.name}: ${pack.name} is ${pack.playstyle}.`,
      (pack) =>
        `Good ${pack.name} players look untouchable, because ${pack.name} is ${pack.playstyle}.`,
    ],
    comboCues: [
      "Land the control first, then layer your damage from safe range instead of walking forward.",
      "Keep your spacing while you cast; the combo should never pull you into dive range.",
    ],
    mistakes: [
      (weakness) => `The positioning mistake that gets you killed is ${weakness}.`,
      (weakness) => `You lose fights by ${weakness}. Keep your range and your control.`,
    ],
    finalTips: [
      (pack, strength) =>
        `Final tip: take over in the ${STRONG_PHASE_LABEL[pack.strongPhase]} with your ${strength}, and build toward ${pack.buildDirection}.`,
      (pack, strength) =>
        `Play for the ${STRONG_PHASE_LABEL[pack.strongPhase]}: protect your ${strength} and build toward ${pack.buildDirection}.`,
    ],
  },
  "combo-burst": {
    hooks: [
      (pack) =>
        `One landed combo, one deleted carry — that is ${pack.name}. ${pack.name} is ${pack.playstyle}.`,
      (pack) => `${pack.name} is not a poke mage. ${pack.name} is ${pack.playstyle}.`,
      (pack) =>
        `Enemies who face-check ${pack.name} disappear, because ${pack.name} is ${pack.playstyle}.`,
    ],
    comboCues: [
      "Never start the sequence until the setup lands; a missed opener means you hold everything and back off.",
      "Full-commit only on a target the combo actually finishes, then leave before the enemy team collapses on you.",
    ],
    mistakes: [
      (weakness) => `The combo mistake that wastes your whole kit is ${weakness}.`,
      (weakness) => `You throw your burst away by ${weakness}. Wait for the setup.`,
    ],
    finalTips: [
      (pack, strength) =>
        `Final tip: force picks in the ${STRONG_PHASE_LABEL[pack.strongPhase]} with your ${strength}, and build toward ${pack.buildDirection}.`,
      (pack, strength) =>
        `Your window is the ${STRONG_PHASE_LABEL[pack.strongPhase]}: use your ${strength} and build toward ${pack.buildDirection}.`,
    ],
  },
};

function templatesFor(archetype: HeroArchetype): ArchetypeTemplates {
  return ARCHETYPE_TEMPLATES[archetype] ?? GENERIC_TEMPLATES;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

function seedStringFor(pack: HeroFactPack, options: CompileHeroScriptOptions): string {
  const variant = options.variant ?? 0;
  const callerSeed = options.seed === undefined ? "" : String(options.seed);
  return `${pack.heroId}|${pack.archetype}|v${variant}|${callerSeed}`;
}

function makeSegment(
  pack: HeroFactPack,
  kind: HeroScriptSegmentKind,
  text: string,
  factFields: readonly HeroFactField[],
): HeroScriptSegment {
  return {
    id: `${pack.heroId}-${kind}`,
    kind,
    text: sentence(text),
    factIds: factFields.map((field) => factId(pack, field)),
    locked: !AI_REPLACEABLE_SEGMENT_KINDS.includes(kind),
  };
}

/**
 * Compile a fact pack into a narration script with hook, combo, rotation,
 * teamfight, mistake and final-tip segments.
 *
 * Deterministic: the same pack and options always produce a deep-equal
 * script. Template selection is seeded by the hero id, so different heroes
 * (and different archetypes) get different phrasing, while `options.variant`
 * / `options.seed` re-roll the selection in a reproducible way.
 */
export function compileHeroScript(
  pack: HeroFactPack,
  options: CompileHeroScriptOptions = {},
): CompiledHeroScript {
  const seed = seedStringFor(pack, options);
  const rng = mulberry32(hashString(seed));
  const templates = templatesFor(pack.archetype);

  const hook = pick(templates.hooks, rng)(pack);
  const comboCue = pick(templates.comboCues, rng);
  const weakness =
    pack.weaknesses.length > 0 ? pick(pack.weaknesses, rng) : "forcing fights you cannot win";
  const mistake = pick(templates.mistakes, rng)(weakness);
  const strength = pack.strengths.length > 0 ? pick(pack.strengths, rng) : "core strengths";
  const finalTip = pick(templates.finalTips, rng)(pack, strength);

  const segments: HeroScriptSegment[] = [
    makeSegment(pack, "hook", hook, ["name", "archetype", "playstyle"]),
    makeSegment(pack, "combo", `Here is the combo: ${pack.combo}. ${comboCue}`, [
      "combo",
      "playstyle",
    ]),
    makeSegment(pack, "rotation", `For rotations, ${pack.rotation}.`, ["rotation", "lane"]),
    makeSegment(pack, "teamfight", `In teamfights, ${pack.teamfight}.`, ["teamfight", "counters"]),
    makeSegment(pack, "mistake", mistake, ["weaknesses"]),
    makeSegment(pack, "finalTip", finalTip, ["strongPhase", "strengths", "buildDirection"]),
  ];

  const text = segments.map((segment) => segment.text).join(" ");
  return {
    heroId: pack.heroId,
    heroName: pack.name,
    archetype: pack.archetype,
    seed,
    cacheKey: buildHeroScriptCacheKey(pack, options),
    segments,
    text,
    wordCount: countWords(text),
  };
}

// ---------------------------------------------------------------------------
// Cache key + in-memory cache
// ---------------------------------------------------------------------------

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`)
    .join(",")}}`;
}

/**
 * Cache key for a compiled script. It hashes the full fact pack content (so
 * editing any fact invalidates old scripts) together with the compile
 * options and the compiler version.
 */
export function buildHeroScriptCacheKey(
  pack: HeroFactPack,
  options: CompileHeroScriptOptions = {},
): string {
  const payload = stableStringify({
    version: HERO_FACT_PACK_SCRIPT_VERSION,
    pack,
    seed: options.seed === undefined ? null : String(options.seed),
    variant: options.variant ?? 0,
  });
  return `hok-fact-pack:v${HERO_FACT_PACK_SCRIPT_VERSION}:${pack.heroId}:${hashHex(payload)}`;
}

function cloneScript(script: CompiledHeroScript): CompiledHeroScript {
  return JSON.parse(JSON.stringify(script)) as CompiledHeroScript;
}

/**
 * Small LRU in-memory cache for compiled scripts. Scripts are cloned on the
 * way in and out so callers can never mutate a cached entry.
 */
export class HeroScriptCache {
  private readonly entries = new Map<string, CompiledHeroScript>();
  private readonly maxEntries: number;

  constructor(maxEntries = 64) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): CompiledHeroScript | undefined {
    const script = this.entries.get(key);
    if (!script) return undefined;
    // Refresh recency for LRU eviction.
    this.entries.delete(key);
    this.entries.set(key, script);
    return cloneScript(script);
  }

  set(key: string, script: CompiledHeroScript): void {
    this.entries.delete(key);
    this.entries.set(key, cloneScript(script));
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

export function createHeroScriptCache(maxEntries?: number): HeroScriptCache {
  return new HeroScriptCache(maxEntries);
}

const sharedHeroScriptCache = new HeroScriptCache();

/** Compile through a cache (the shared cache by default). */
export function compileHeroScriptCached(
  pack: HeroFactPack,
  options: CompileHeroScriptOptions = {},
  cache: HeroScriptCache = sharedHeroScriptCache,
): CompiledHeroScript {
  const key = buildHeroScriptCacheKey(pack, options);
  const cached = cache.get(key);
  if (cached) return cached;
  const script = compileHeroScript(pack, options);
  cache.set(key, script);
  return cloneScript(script);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ScriptValidationIssueCode =
  | "missing-hero-name"
  | "missing-combo"
  | "arcana-150"
  | "too-short"
  | "too-long"
  | "unknown-fact-id"
  | "missing-segment"
  | "empty-segment";

export type ScriptValidationIssue = {
  code: ScriptValidationIssueCode;
  message: string;
  segmentId?: string;
};

export type ScriptValidationResult = {
  valid: boolean;
  errors: ScriptValidationIssue[];
  wordCount: number;
};

export type ValidateScriptOptions = {
  minWords?: number;
  maxWords?: number;
};

export const DEFAULT_MIN_SCRIPT_WORDS = 50;
export const DEFAULT_MAX_SCRIPT_WORDS = 180;

/** True when the text mentions arcana level 150, which must never be narrated. */
export function mentionsArcana150(text: string): boolean {
  return /\barcana\b[^.!?]{0,24}\b150\b/i.test(text) || /\b150\b[^.!?]{0,24}\barcana\b/i.test(text);
}

/**
 * Normalize combo / script text so equivalent spellings compare equal:
 * "Skill 2 + Ultimate + dash ×2" and "skill2+ult+dashx2" normalize the same.
 */
export function normalizeComboText(text: string): string {
  return text
    .toLowerCase()
    .replace(/×/g, "x")
    .replace(/\bultimate\b/g, "ult")
    .replace(/\bskill\s+(\d)/g, "skill$1")
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9+]/g, "");
}

function scriptParts(script: CompiledHeroScript | readonly HeroScriptSegment[] | string): {
  text: string;
  segments: readonly HeroScriptSegment[] | null;
} {
  if (typeof script === "string") return { text: script, segments: null };
  if ("segments" in script) return { text: script.text, segments: script.segments };
  return { text: script.map((segment) => segment.text).join(" "), segments: script };
}

/**
 * Validate a script (compiled object, segment list, or plain text) against
 * its fact pack:
 * - the hero name must be mentioned,
 * - the pack's exact combo must be present (spelling variants accepted),
 * - arcana level 150 must never be mentioned,
 * - word count must stay within bounds,
 * - every referenced fact id must exist in the pack,
 * - structured scripts must contain every compiled segment kind, non-empty.
 */
export function validateScriptAgainstFactPack(
  script: CompiledHeroScript | readonly HeroScriptSegment[] | string,
  pack: HeroFactPack,
  options: ValidateScriptOptions = {},
): ScriptValidationResult {
  const errors: ScriptValidationIssue[] = [];
  const { text, segments } = scriptParts(script);
  const wordCount = countWords(text);
  const minWords = options.minWords ?? DEFAULT_MIN_SCRIPT_WORDS;
  const maxWords = options.maxWords ?? DEFAULT_MAX_SCRIPT_WORDS;

  if (!new RegExp(`\\b${pack.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
    errors.push({
      code: "missing-hero-name",
      message: `Script does not mention the hero name "${pack.name}".`,
    });
  }

  if (!normalizeComboText(text).includes(normalizeComboText(pack.combo))) {
    errors.push({
      code: "missing-combo",
      message: `Script does not contain the fact-pack combo "${pack.combo}".`,
    });
  }

  if (mentionsArcana150(text)) {
    errors.push({
      code: "arcana-150",
      message: "Script mentions arcana level 150, which must never be narrated.",
    });
  }

  if (wordCount < minWords) {
    errors.push({
      code: "too-short",
      message: `Script is ${wordCount} words, below the minimum of ${minWords}.`,
    });
  }
  if (wordCount > maxWords) {
    errors.push({
      code: "too-long",
      message: `Script is ${wordCount} words, above the maximum of ${maxWords}.`,
    });
  }

  if (segments) {
    const knownFactIds = new Set(getFactPackFactIds(pack));
    const presentKinds = new Set<HeroScriptSegmentKind>();
    for (const segment of segments) {
      presentKinds.add(segment.kind);
      if (segment.text.trim() === "") {
        errors.push({
          code: "empty-segment",
          message: `Segment "${segment.id}" (${segment.kind}) is empty.`,
          segmentId: segment.id,
        });
      }
      for (const id of segment.factIds) {
        if (!knownFactIds.has(id)) {
          errors.push({
            code: "unknown-fact-id",
            message: `Segment "${segment.id}" references unknown fact id "${id}" for hero "${pack.heroId}".`,
            segmentId: segment.id,
          });
        }
      }
    }
    for (const kind of COMPILED_SEGMENT_KINDS) {
      if (!presentKinds.has(kind)) {
        errors.push({
          code: "missing-segment",
          message: `Script is missing the required "${kind}" segment.`,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors, wordCount };
}

// ---------------------------------------------------------------------------
// AI delta (hook / transition only; fact segments locked)
// ---------------------------------------------------------------------------

/**
 * The only changes an AI is allowed to make to a compiled script. The
 * canonical structured-JSON shape is exactly:
 *
 * ```json
 * { "hook": "new opening line", "transition": "bridge into the combo" }
 * ```
 *
 * Both fields are optional, but at least one must be present. Any other key
 * (for example an attempted "combo" rewrite) is rejected.
 */
export type AiScriptDelta = {
  hook?: string;
  transition?: string;
};

export type ParseAiScriptDeltaResult =
  { ok: true; delta: AiScriptDelta } | { ok: false; errors: string[] };

export const MAX_AI_HOOK_CHARS = 280;
export const MAX_AI_TRANSITION_CHARS = 200;

function validateDeltaText(
  field: "hook" | "transition",
  value: unknown,
  errors: string[],
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    errors.push(`"${field}" must be a string.`);
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    errors.push(`"${field}" must not be empty.`);
    return undefined;
  }
  const maxChars = field === "hook" ? MAX_AI_HOOK_CHARS : MAX_AI_TRANSITION_CHARS;
  if (trimmed.length > maxChars) {
    errors.push(`"${field}" is ${trimmed.length} characters, above the maximum of ${maxChars}.`);
    return undefined;
  }
  if (mentionsArcana150(trimmed)) {
    errors.push(`"${field}" mentions arcana level 150, which must never be narrated.`);
    return undefined;
  }
  return trimmed;
}

/**
 * Safely parse an AI delta from a JSON string (markdown code fences are
 * tolerated) or an already-parsed value. Never throws; malformed JSON,
 * non-object payloads, unknown keys and invalid field values all return
 * `{ ok: false, errors }`.
 */
export function parseAiScriptDelta(input: unknown): ParseAiScriptDeltaResult {
  let value: unknown = input;
  if (typeof input === "string") {
    const stripped = input
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    if (stripped === "") return { ok: false, errors: ["AI delta is empty."] };
    try {
      value = JSON.parse(stripped) as unknown;
    } catch {
      return { ok: false, errors: ["AI delta is not valid JSON."] };
    }
  }

  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["AI delta must be a JSON object."] };
  }

  const record = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(record)) {
    if (key !== "hook" && key !== "transition") {
      errors.push(
        `Unknown or locked field "${key}": an AI delta may only replace "hook" and "transition".`,
      );
    }
  }

  const hook = validateDeltaText("hook", record["hook"], errors);
  const transition = validateDeltaText("transition", record["transition"], errors);

  if (errors.length > 0) return { ok: false, errors };
  if (hook === undefined && transition === undefined) {
    return { ok: false, errors: ['AI delta must contain at least one of "hook" or "transition".'] };
  }

  const delta: AiScriptDelta = {};
  if (hook !== undefined) delta.hook = hook;
  if (transition !== undefined) delta.transition = transition;
  return { ok: true, delta };
}

/**
 * Apply an AI delta to a compiled script, returning a new script. The
 * original is never mutated. Only the hook may be replaced in place; a
 * transition replaces an existing transition segment or is inserted right
 * after the hook. Locked fact segments are carried over byte-for-byte.
 *
 * Throws if the delta contains anything other than a valid hook/transition
 * (including locked-segment keys smuggled in past the type checker).
 */
export function applyAiDelta(script: CompiledHeroScript, delta: AiScriptDelta): CompiledHeroScript {
  const parsed = parseAiScriptDelta(delta);
  if (!parsed.ok) {
    throw new Error(`Invalid AI script delta: ${parsed.errors.join(" ")}`);
  }
  const { hook, transition } = parsed.delta;

  const segments: HeroScriptSegment[] = script.segments.map((segment) => ({
    ...segment,
    factIds: [...segment.factIds],
  }));

  if (hook !== undefined) {
    const hookSegment: HeroScriptSegment = {
      id: `${script.heroId}-hook`,
      kind: "hook",
      text: sentence(capitalize(hook)),
      // AI-written text is not sourced from pack facts.
      factIds: [],
      locked: false,
    };
    const hookIndex = segments.findIndex((segment) => segment.kind === "hook");
    if (hookIndex >= 0) segments[hookIndex] = hookSegment;
    else segments.unshift(hookSegment);
  }

  if (transition !== undefined) {
    const transitionSegment: HeroScriptSegment = {
      id: `${script.heroId}-transition`,
      kind: "transition",
      text: sentence(capitalize(transition)),
      factIds: [],
      locked: false,
    };
    const transitionIndex = segments.findIndex((segment) => segment.kind === "transition");
    if (transitionIndex >= 0) {
      segments[transitionIndex] = transitionSegment;
    } else {
      const hookIndex = segments.findIndex((segment) => segment.kind === "hook");
      segments.splice(hookIndex + 1, 0, transitionSegment);
    }
  }

  const text = segments.map((segment) => segment.text).join(" ");
  return {
    ...script,
    cacheKey: `${script.cacheKey}+ai:${hashHex(stableStringify(parsed.delta))}`,
    segments,
    text,
    wordCount: countWords(text),
  };
}
