import { describe, expect, it } from "vitest";
import {
  ANGELA_FACT_PACK,
  COMPILED_SEGMENT_KINDS,
  HERO_FACT_PACKS,
  RANKED_POPULARITY_PRIORITY,
  SHANGGUAN_FACT_PACK,
  TOURNAMENT_PICK_PRIORITY,
  XIAO_QIAO_FACT_PACK,
  applyAiDelta,
  buildHeroScriptCacheKey,
  compileHeroScript,
  compileHeroScriptCached,
  createHeroScriptCache,
  factId,
  getFactPackFactIds,
  getHeroFactPack,
  mentionsArcana150,
  normalizeComboText,
  parseAiScriptDelta,
  validateScriptAgainstFactPack,
  type HeroFactPack,
} from "./hok-hero-fact-pack";

describe("seed fact packs", () => {
  it("ships tournament-priority packs first, Shangguan last", () => {
    expect(HERO_FACT_PACKS.map((pack) => pack.heroId)).toEqual([
      "dunshan",
      "haya",
      "guan-yu",
      "zilong",
      "aoyin",
      "meowsen",
      "kui",
      "zhang-fei",
      "nezha",
      "cao-cao",
      "pei",
      "charlotte",
      "jing",
      "yang-jian",
      "dyadia",
      "shouyue",
      "angela",
      "xiao-qiao",
      "hou-yi",
      "marco-polo",
      "daji",
      "li-xin",
      "lady-sun",
      "dun",
      "kongming",
      "erin",
      "lam",
      "consort-yu",
      "luban-no-7",
      "sun-ce",
      "wang-zhaojun",
      "augran",
      "butterfly",
      "shangguan",
    ]);
  });

  it("ranks tournament priority by presence, highest first", () => {
    const presence = TOURNAMENT_PICK_PRIORITY.map((entry) => entry.presencePercent);
    expect(presence).toEqual([...presence].sort((a, b) => b - a));
    expect(TOURNAMENT_PICK_PRIORITY[0]).toMatchObject({ heroId: "dunshan", picks: 50, bans: 161 });
    // Every S/A-tier priority hero down to Shouyue already has a fact pack.
    const packIds = new Set(HERO_FACT_PACKS.map((pack) => pack.heroId));
    for (const entry of TOURNAMENT_PICK_PRIORITY.slice(0, 16)) {
      expect(packIds.has(entry.heroId)).toBe(true);
    }
  });

  it("ranks ranked popularity by pick rate and covers every listed hero", () => {
    const picks = RANKED_POPULARITY_PRIORITY.map((e) => e.pickRatePercent);
    expect(picks).toEqual([...picks].sort((a, b) => b - a));
    expect(RANKED_POPULARITY_PRIORITY[0]).toMatchObject({
      heroId: "hou-yi",
      pickRatePercent: 2.59,
    });
    const ids = new Set(HERO_FACT_PACKS.map((p) => p.heroId));
    for (const e of RANKED_POPULARITY_PRIORITY) expect(ids.has(e.heroId)).toBe(true);
    expect(HERO_FACT_PACKS).toHaveLength(34);
  });

  it("uses Abigail's exact Shangguan combo", () => {
    expect(SHANGGUAN_FACT_PACK.combo).toBe("Skill 2 + Ultimate + dash ×2 + Skill 1 + dash ×3");
  });

  it("gives every pack all required fact fields", () => {
    for (const pack of HERO_FACT_PACKS) {
      expect(pack.heroId).not.toBe("");
      expect(pack.name).not.toBe("");
      expect(pack.role).not.toBe("");
      expect(pack.lane).not.toBe("");
      expect(pack.archetype).not.toBe("");
      expect(pack.combo).not.toBe("");
      expect(pack.playstyle).not.toBe("");
      expect(pack.rotation).not.toBe("");
      expect(pack.teamfight).not.toBe("");
      expect(pack.buildDirection).not.toBe("");
      expect(pack.counters.length).toBeGreaterThan(0);
      expect(pack.strengths.length).toBeGreaterThan(0);
      expect(pack.weaknesses.length).toBeGreaterThan(0);
      expect(pack.strongPhase).not.toBe("");
    }
  });

  it("keeps combo, playstyle, rotation and archetype distinct per hero", () => {
    const distinct = (pick: (pack: HeroFactPack) => string) =>
      new Set(HERO_FACT_PACKS.map(pick)).size;
    expect(distinct((pack) => pack.combo)).toBe(HERO_FACT_PACKS.length);
    expect(distinct((pack) => pack.playstyle)).toBe(HERO_FACT_PACKS.length);
    expect(distinct((pack) => pack.rotation)).toBe(HERO_FACT_PACKS.length);
    expect(distinct((pack) => pack.teamfight)).toBe(HERO_FACT_PACKS.length);
    expect(distinct((pack) => pack.archetype)).toBeGreaterThanOrEqual(3);
  });

  it("never mentions arcana 150 in any seed fact", () => {
    for (const pack of HERO_FACT_PACKS) {
      expect(mentionsArcana150(JSON.stringify(pack))).toBe(false);
    }
  });

  it("looks packs up by id or name, ignoring case and punctuation", () => {
    expect(getHeroFactPack("shangguan")).toBe(SHANGGUAN_FACT_PACK);
    expect(getHeroFactPack("Shangguan")).toBe(SHANGGUAN_FACT_PACK);
    expect(getHeroFactPack("Xiao Qiao")).toBe(XIAO_QIAO_FACT_PACK);
    expect(getHeroFactPack("xiao-qiao")).toBe(XIAO_QIAO_FACT_PACK);
    expect(getHeroFactPack(" ANGELA ")).toBe(ANGELA_FACT_PACK);
    expect(getHeroFactPack("not-a-hero")).toBeUndefined();
    expect(getHeroFactPack("")).toBeUndefined();
  });

  it("exposes stable fact ids for every field", () => {
    expect(factId(SHANGGUAN_FACT_PACK, "combo")).toBe("shangguan.combo");
    const ids = getFactPackFactIds(XIAO_QIAO_FACT_PACK);
    expect(ids).toContain("xiao-qiao.combo");
    expect(ids).toContain("xiao-qiao.rotation");
    expect(ids).toContain("xiao-qiao.strongPhase");
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("compileHeroScript", () => {
  it("produces hook/combo/rotation/teamfight/mistake/finalTip segments in order", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    expect(script.segments.map((segment) => segment.kind)).toEqual([...COMPILED_SEGMENT_KINDS]);
    expect(script.heroId).toBe("shangguan");
    expect(script.heroName).toBe("Shangguan");
    expect(script.archetype).toBe("mobile-burst");
    expect(script.text).toBe(script.segments.map((s) => s.text).join(" "));
    expect(script.wordCount).toBe(script.text.split(/\s+/).length);
  });

  it("locks fact segments and leaves the hook replaceable", () => {
    const script = compileHeroScript(ANGELA_FACT_PACK);
    for (const segment of script.segments) {
      expect(segment.locked).toBe(segment.kind !== "hook");
      expect(segment.id).toBe(`angela-${segment.kind}`);
      expect(segment.factIds.length).toBeGreaterThan(0);
      for (const id of segment.factIds) {
        expect(getFactPackFactIds(ANGELA_FACT_PACK)).toContain(id);
      }
    }
  });

  it("embeds the exact combo, hero name, rotation and teamfight facts", () => {
    for (const pack of HERO_FACT_PACKS) {
      const script = compileHeroScript(pack);
      expect(script.text).toContain(pack.name);
      expect(script.text).toContain(pack.combo);
      expect(script.text).toContain(pack.rotation);
      expect(script.text).toContain(pack.teamfight);
      expect(script.text).toContain(pack.buildDirection);
    }
  });

  it("is deterministic for the same pack and options", () => {
    expect(compileHeroScript(XIAO_QIAO_FACT_PACK)).toEqual(compileHeroScript(XIAO_QIAO_FACT_PACK));
    expect(compileHeroScript(XIAO_QIAO_FACT_PACK, { variant: 2, seed: "abc" })).toEqual(
      compileHeroScript(XIAO_QIAO_FACT_PACK, { variant: 2, seed: "abc" }),
    );
  });

  it("seeds selection by hero id, so heroes do not share phrasing", () => {
    const scripts = HERO_FACT_PACKS.map((pack) => compileHeroScript(pack));
    expect(new Set(scripts.map((s) => s.seed)).size).toBe(HERO_FACT_PACKS.length);
    expect(new Set(scripts.map((s) => s.text)).size).toBe(HERO_FACT_PACKS.length);
    // Same caller seed still seeds differently per hero.
    const seeded = HERO_FACT_PACKS.map((pack) => compileHeroScript(pack, { seed: "same" }));
    expect(new Set(seeded.map((s) => s.seed)).size).toBe(HERO_FACT_PACKS.length);
    expect(new Set(seeded.map((s) => s.text)).size).toBe(HERO_FACT_PACKS.length);
  });

  it("varies phrasing across variants while keeping facts intact", () => {
    const texts = new Set<string>();
    for (let variant = 0; variant < 12; variant += 1) {
      const script = compileHeroScript(SHANGGUAN_FACT_PACK, { variant });
      expect(script.text).toContain(SHANGGUAN_FACT_PACK.combo);
      expect(validateScriptAgainstFactPack(script, SHANGGUAN_FACT_PACK).valid).toBe(true);
      texts.add(script.text);
    }
    expect(texts.size).toBeGreaterThan(1);
  });

  it("compiles every seed pack to a valid script at guide length", () => {
    for (const pack of HERO_FACT_PACKS) {
      for (let variant = 0; variant < 6; variant += 1) {
        const script = compileHeroScript(pack, { variant });
        const result = validateScriptAgainstFactPack(script, pack);
        expect(result.errors).toEqual([]);
        expect(result.valid).toBe(true);
        expect(script.wordCount).toBeGreaterThanOrEqual(50);
        expect(script.wordCount).toBeLessThanOrEqual(180);
      }
    }
  });

  it("falls back to generic templates for archetypes without a template bank", () => {
    const pack: HeroFactPack = {
      ...ANGELA_FACT_PACK,
      heroId: "test-tank",
      name: "Test Tank",
      role: "tank",
      lane: "clash",
      archetype: "frontline",
    };
    const script = compileHeroScript(pack);
    expect(script.text).toContain("Test Tank");
    expect(validateScriptAgainstFactPack(script, pack).valid).toBe(true);
  });
});

describe("validateScriptAgainstFactPack", () => {
  it("accepts spelling variants of the combo in plain text", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    const variant = script.text.replace(
      SHANGGUAN_FACT_PACK.combo,
      "skill2 + ult + dash x2 + skill1 + dash x3",
    );
    expect(validateScriptAgainstFactPack(variant, SHANGGUAN_FACT_PACK).valid).toBe(true);
    expect(normalizeComboText("Skill 2 + Ultimate + dash ×2")).toBe(
      normalizeComboText("skill2+ult+dashx2"),
    );
  });

  it("flags a missing hero name", () => {
    const script = compileHeroScript(ANGELA_FACT_PACK);
    const result = validateScriptAgainstFactPack(
      script.text.replaceAll("Angela", "She"),
      ANGELA_FACT_PACK,
    );
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain("missing-hero-name");
  });

  it("flags a missing or wrong combo", () => {
    const script = compileHeroScript(XIAO_QIAO_FACT_PACK);
    const wrongHeroCombo = script.text.replace(XIAO_QIAO_FACT_PACK.combo, ANGELA_FACT_PACK.combo);
    const result = validateScriptAgainstFactPack(wrongHeroCombo, XIAO_QIAO_FACT_PACK);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain("missing-combo");
  });

  it("flags arcana 150 mentions in any phrasing, but not a bare 150", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    for (const phrase of [
      "Use arcana level 150 for this.",
      "Your 150 arcana setup matters.",
      "Arcana: 150 is the goal.",
    ]) {
      const result = validateScriptAgainstFactPack(`${script.text} ${phrase}`, SHANGGUAN_FACT_PACK);
      expect(result.errors.map((e) => e.code)).toContain("arcana-150");
    }
    const bare = validateScriptAgainstFactPack(
      `${script.text} That is 150 gold of value.`,
      SHANGGUAN_FACT_PACK,
      TOURNAMENT_PICK_PRIORITY,
    );
    expect(bare.errors.map((e) => e.code)).not.toContain("arcana-150");
    expect(mentionsArcana150("arcana level 150")).toBe(true);
    expect(mentionsArcana150("level 150")).toBe(false);
  });

  it("flags scripts that are too short or too long, honoring custom bounds", () => {
    const short = validateScriptAgainstFactPack(
      `Angela combo: ${ANGELA_FACT_PACK.combo}.`,
      ANGELA_FACT_PACK,
    );
    expect(short.errors.map((e) => e.code)).toContain("too-short");

    const script = compileHeroScript(ANGELA_FACT_PACK);
    const long = validateScriptAgainstFactPack(
      `${script.text} ${"filler ".repeat(200)}`,
      ANGELA_FACT_PACK,
    );
    expect(long.errors.map((e) => e.code)).toContain("too-long");

    const custom = validateScriptAgainstFactPack(script, ANGELA_FACT_PACK, {
      minWords: script.wordCount + 1,
      maxWords: script.wordCount - 1,
    });
    expect(custom.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(["too-short", "too-long"]),
    );
  });

  it("flags unknown fact ids, including another hero's fact ids", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    const tampered = {
      ...script,
      segments: script.segments.map((segment) =>
        segment.kind === "combo"
          ? { ...segment, factIds: ["shangguan.combo", "shangguan.damage", "angela.combo"] }
          : segment,
      ),
    };
    const result = validateScriptAgainstFactPack(tampered, SHANGGUAN_FACT_PACK);
    const unknown = result.errors.filter((e) => e.code === "unknown-fact-id");
    expect(unknown).toHaveLength(2);
    expect(unknown[0]?.segmentId).toBe("shangguan-combo");
    expect(result.valid).toBe(false);
  });

  it("flags missing and empty segments in structured scripts", () => {
    const script = compileHeroScript(XIAO_QIAO_FACT_PACK);
    const missing = validateScriptAgainstFactPack(
      script.segments.filter((segment) => segment.kind !== "mistake"),
      XIAO_QIAO_FACT_PACK,
    );
    expect(missing.errors.map((e) => e.code)).toContain("missing-segment");

    const emptied = validateScriptAgainstFactPack(
      script.segments.map((segment) =>
        segment.kind === "rotation" ? { ...segment, text: "  " } : segment,
      ),
      XIAO_QIAO_FACT_PACK,
    );
    expect(emptied.errors.map((e) => e.code)).toContain("empty-segment");
  });
});

describe("cache key and in-memory cache", () => {
  it("builds stable, hero-scoped cache keys", () => {
    const key = buildHeroScriptCacheKey(SHANGGUAN_FACT_PACK);
    expect(key).toMatch(/^hok-fact-pack:v1:shangguan:[0-9a-f]{8}$/);
    expect(buildHeroScriptCacheKey(SHANGGUAN_FACT_PACK)).toBe(key);
    expect(compileHeroScript(SHANGGUAN_FACT_PACK).cacheKey).toBe(key);
  });

  it("changes the key when facts or options change", () => {
    const base = buildHeroScriptCacheKey(ANGELA_FACT_PACK);
    expect(buildHeroScriptCacheKey({ ...ANGELA_FACT_PACK, combo: "Skill 1 + Ultimate" })).not.toBe(
      base,
    );
    expect(buildHeroScriptCacheKey({ ...ANGELA_FACT_PACK, strengths: ["new strength"] })).not.toBe(
      base,
    );
    expect(buildHeroScriptCacheKey(ANGELA_FACT_PACK, { variant: 1 })).not.toBe(base);
    expect(buildHeroScriptCacheKey(ANGELA_FACT_PACK, { seed: "x" })).not.toBe(base);
    expect(buildHeroScriptCacheKey(XIAO_QIAO_FACT_PACK)).not.toBe(base);
  });

  it("serves compiled scripts from cache and isolates mutations", () => {
    const cache = createHeroScriptCache();
    const first = compileHeroScriptCached(XIAO_QIAO_FACT_PACK, {}, cache);
    expect(cache.size).toBe(1);
    const second = compileHeroScriptCached(XIAO_QIAO_FACT_PACK, {}, cache);
    expect(second).toEqual(first);
    expect(cache.size).toBe(1);

    // Mutating a returned script must not poison the cached entry.
    (second.segments[0] as { text: string }).text = "tampered";
    const third = compileHeroScriptCached(XIAO_QIAO_FACT_PACK, {}, cache);
    expect(third.segments[0]?.text).not.toBe("tampered");
    expect(third).toEqual(first);
  });

  it("evicts least-recently-used entries beyond capacity", () => {
    const cache = createHeroScriptCache(2);
    const a = compileHeroScript(SHANGGUAN_FACT_PACK, { variant: 0 });
    const b = compileHeroScript(SHANGGUAN_FACT_PACK, { variant: 1 });
    const c = compileHeroScript(SHANGGUAN_FACT_PACK, { variant: 2 });
    cache.set(a.cacheKey, a);
    cache.set(b.cacheKey, b);
    expect(cache.get(a.cacheKey)).toEqual(a); // refresh a; b is now oldest
    cache.set(c.cacheKey, c);
    expect(cache.size).toBe(2);
    expect(cache.has(a.cacheKey)).toBe(true);
    expect(cache.has(b.cacheKey)).toBe(false);
    expect(cache.has(c.cacheKey)).toBe(true);
    expect(cache.delete(c.cacheKey)).toBe(true);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get(a.cacheKey)).toBeUndefined();
  });
});

describe("AI delta parsing", () => {
  it("parses the canonical JSON shape from strings and objects", () => {
    expect(parseAiScriptDelta('{"hook":"New hook","transition":"Now the combo"}')).toEqual({
      ok: true,
      delta: { hook: "New hook", transition: "Now the combo" },
    });
    expect(parseAiScriptDelta({ hook: "  Trimmed  " })).toEqual({
      ok: true,
      delta: { hook: "Trimmed" },
    });
    expect(parseAiScriptDelta('```json\n{"transition":"Bridge"}\n```')).toEqual({
      ok: true,
      delta: { transition: "Bridge" },
    });
  });

  it("rejects malformed JSON and non-object payloads without throwing", () => {
    for (const input of ["{not json", "", "   ", "[]", '"text"', "42", null, undefined, 42, []]) {
      const result = parseAiScriptDelta(input);
      expect(result.ok).toBe(false);
    }
  });

  it("rejects attempts to rewrite locked fact segments", () => {
    for (const key of ["combo", "rotation", "teamfight", "mistake", "finalTip", "text"]) {
      const result = parseAiScriptDelta({ hook: "ok", [key]: "rewrite" });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.join(" ")).toContain(key);
    }
  });

  it("rejects empty, non-string, over-long and arcana-150 fields", () => {
    expect(parseAiScriptDelta({}).ok).toBe(false);
    expect(parseAiScriptDelta({ hook: "   " }).ok).toBe(false);
    expect(parseAiScriptDelta({ hook: 123 }).ok).toBe(false);
    expect(parseAiScriptDelta({ hook: "x".repeat(281) }).ok).toBe(false);
    expect(parseAiScriptDelta({ transition: "x".repeat(201) }).ok).toBe(false);
    expect(parseAiScriptDelta({ hook: "Use arcana level 150" }).ok).toBe(false);
  });
});

describe("applyAiDelta", () => {
  it("replaces only the hook and inserts a transition after it", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    const updated = applyAiDelta(script, {
      hook: "this dash combo deletes carries",
      transition: "here is exactly how it works",
    });

    expect(updated.segments.map((s) => s.kind)).toEqual([
      "hook",
      "transition",
      "combo",
      "rotation",
      "teamfight",
      "mistake",
      "finalTip",
    ]);
    expect(updated.segments[0]?.text).toBe("This dash combo deletes carries.");
    expect(updated.segments[0]?.locked).toBe(false);
    expect(updated.segments[0]?.factIds).toEqual([]);
    expect(updated.segments[1]?.text).toBe("Here is exactly how it works.");
    expect(updated.segments[1]?.locked).toBe(false);

    // Locked fact segments are carried over byte-for-byte.
    const lockedBefore = script.segments.filter((s) => s.locked);
    const lockedAfter = updated.segments.filter((s) => s.locked);
    expect(lockedAfter).toEqual(lockedBefore);
    expect(updated.text).toContain(SHANGGUAN_FACT_PACK.combo);
    expect(updated.wordCount).toBe(updated.text.split(/\s+/).length);
    expect(updated.cacheKey).not.toBe(script.cacheKey);
    expect(updated.cacheKey.startsWith(script.cacheKey)).toBe(true);
  });

  it("does not mutate the original script", () => {
    const script = compileHeroScript(ANGELA_FACT_PACK);
    const snapshot = JSON.parse(JSON.stringify(script)) as unknown;
    applyAiDelta(script, { hook: "A brand new hook for Angela" });
    expect(script).toEqual(snapshot);
  });

  it("replaces an existing transition instead of stacking another one", () => {
    const script = compileHeroScript(XIAO_QIAO_FACT_PACK);
    const once = applyAiDelta(script, { transition: "First bridge" });
    const twice = applyAiDelta(once, { transition: "Second bridge" });
    expect(twice.segments.filter((s) => s.kind === "transition")).toHaveLength(1);
    expect(twice.text).toContain("Second bridge.");
    expect(twice.text).not.toContain("First bridge");
    // Hook untouched when the delta has no hook.
    expect(twice.segments[0]?.text).toBe(script.segments[0]?.text);
  });

  it("keeps the updated script valid against its fact pack", () => {
    const script = compileHeroScript(ANGELA_FACT_PACK);
    const updated = applyAiDelta(script, {
      hook: "Angela deletes you from that bush before you even react",
      transition: "Here is the exact sequence",
    });
    expect(validateScriptAgainstFactPack(updated, ANGELA_FACT_PACK).valid).toBe(true);
  });

  it("throws on locked-segment rewrites smuggled past the types", () => {
    const script = compileHeroScript(SHANGGUAN_FACT_PACK);
    expect(() => applyAiDelta(script, { combo: "Skill 1 only" } as never)).toThrow(
      /locked|only replace/i,
    );
    expect(() => applyAiDelta(script, {})).toThrow();
    expect(() => applyAiDelta(script, { hook: "arcana level 150 build" })).toThrow(/arcana/i);
  });
});
