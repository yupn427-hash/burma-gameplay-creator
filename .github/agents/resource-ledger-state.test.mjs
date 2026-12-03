import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  MAX_EVENTS,
  MAX_STATE_BYTES,
  createResources,
  loadState,
  migrateState,
  redactResourceMessage,
  saveStateAtomic,
  toLegacyQuota,
  validateResourceLedger,
  validateState
} from "./resource-ledger-state.mjs";

const NOW = Date.parse("2026-12-02T10:00:00.000Z");

function legacyState(overrides = {}) {
  return {
    schema_version: 1,
    quota: {
      policy: "free-tier-only",
      daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
      monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
      last_error: null,
      retry_after: null,
    },
    ...overrides,
  };
}

function resourcesWith(overrides = {}) {
  return {
    ...createResources({ now: NOW }),
    providers: {
      gemini: {
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        tier: "free",
        limits: { daily_calls: 10, monthly_calls: 100, daily_tokens: 1000, monthly_tokens: 10000 },
        usage: {
          daily: { calls: 0, tokens: 0, window_start: new Date(NOW).toISOString(), resets_at: "2026-12-03T00:00:00.000Z" },
          monthly: { calls: 0, tokens: 0, window_start: new Date(NOW).toISOString(), resets_at: "2027-01-01T00:00:00.000Z" },
        },
        retry_after: null,
        last_error: null,
        last_failure_kind: null,
        updated_at: new Date(NOW).toISOString(),
      },
    },
    ...overrides,
  };
}

test("creates a versioned free-tier-only resources ledger", () => {
  const resources = createResources({ now: NOW });
  assert.equal(resources.schema_version, 1);
  assert.equal(resources.policy, "free-tier-only");
  assert.deepEqual(resources.providers, {});
  assert.deepEqual(resources.events, []);
  assert.equal(validateResourceLedger(resources), true);
});

test("redacts GitHub, Slack, OpenAI, and AWS token formats", () => {
  const tokens = [
    "ghp_abcdefghijklmnopqrstuvwxyz",
    "github_pat_abcdefghijklmnopqrstuvwxyz",
    "sk-abcdefghijklmnopqrstuvwxyz",
    "xoxb-abcdefghijklmnopqrstuvwxyz",
    "AKIAABCDEFGHIJKLMNOP",
  ];
  for (const token of tokens) assert.equal(redactResourceMessage(token), "[REDACTED]");
});

test("migrates legacy quota retry and error state without deleting legacy fields", () => {
  const state = legacyState({
    quota: {
      ...legacyState().quota,
      retry_after: "2026-12-03T00:00:00.000Z",
      last_error: "Daily quota AIza1234567890123456789012345 api_key=secret",
    },
  });
  const migrated = migrateState(state, { now: NOW });
  assert.equal(migrated.resources.policy, "free-tier-only");
  assert.equal(migrated.resources.providers.gemini.retry_after, "2026-12-03T00:00:00.000Z");
  assert.equal(migrated.resources.providers.gemini.last_failure_kind, "legacy_quota_wait");
  assert.match(migrated.resources.providers.gemini.last_error, /REDACTED/);
  assert.doesNotMatch(migrated.resources.providers.gemini.last_error, /AIza|secret/);
  assert.deepEqual(migrated.quota, state.quota);
  assert.equal(validateState(migrated), true);
});

test("migrates a legacy error without a retry time as a provider error", () => {
  const state = legacyState({ quota: { ...legacyState().quota, last_error: "bad request" } });
  const migrated = migrateState(state, { now: NOW });
  assert.equal(migrated.resources.providers.gemini.last_failure_kind, "provider_error");
  assert.equal(migrated.resources.providers.gemini.retry_after, null);
});

test("migrates a state without legacy quota to an empty resources ledger", () => {
  const migrated = migrateState({ schema_version: 1 }, { now: NOW });
  assert.deepEqual(migrated.resources.providers, {});
  assert.equal(validateState(migrated), true);
});

test("migration is idempotent and does not rewrite existing resources", () => {
  const once = migrateState(legacyState(), { now: NOW });
  const twice = migrateState(once, { now: NOW + 1000 });
  assert.deepEqual(twice, once);
  const existing = { ...legacyState(), resources: resourcesWith() };
  const migrated = migrateState(existing, { now: NOW + 1000 });
  assert.deepEqual(migrated.resources, existing.resources);
});

test("rejects a paid legacy policy and malformed legacy timestamps", () => {
  assert.throws(
    () => migrateState(legacyState({ quota: { ...legacyState().quota, policy: "paid" } }), { now: NOW }),
    /free-tier-only/,
  );
  assert.throws(
    () => migrateState({ ...legacyState({ quota: { ...legacyState().quota, policy: "paid" } }), resources: resourcesWith() }, { now: NOW }),
    /free-tier-only/,
  );
  assert.throws(
    () => migrateState(legacyState({ quota: { ...legacyState().quota, retry_after: "not-a-date" } }), { now: NOW }),
    /Invalid state.quota.retry_after/,
  );
  assert.throws(() => migrateState(null, { now: NOW }), /State must be an object/);
  assert.throws(() => migrateState({ schema_version: 2 }, { now: NOW }), /Unsupported/);
});

test("validates state and requires state.resources", () => {
  assert.throws(() => validateState({ schema_version: 1 }), /state.resources/);
  assert.throws(() => validateState({ schema_version: 1, resources: null }), /state.resources/);
  assert.throws(() => validateState({ schema_version: 1, resources: { ...resourcesWith(), policy: "paid" } }), /free-tier-only/);
  assert.equal(validateState({ schema_version: 1, resources: resourcesWith() }), true);
});

test("rejects malformed resource ledgers", () => {
  const valid = resourcesWith();
  const cases = [
    null,
    { ...valid, schema_version: 2 },
    { ...valid, policy: "paid" },
    { ...valid, providers: null },
    { ...valid, events: null },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, tier: "paid" } } },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, paid: true } } },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, last_failure_kind: "weird" } } },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, limits: { daily_calls: -1 } } } },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, limits: { ...valid.providers.gemini.limits, daily_calls: Number.MAX_SAFE_INTEGER + 1 } } } },
    {
      ...valid,
      providers: {
        gemini: {
          ...valid.providers.gemini,
          usage: {
            ...valid.providers.gemini.usage,
            daily: { calls: -1, tokens: 0, window_start: valid.updated_at, resets_at: "2026-12-03T00:00:00.000Z" },
          },
        },
      },
    },
    { ...valid, events: [{ idempotency_key: "", type: "usage", provider: "gemini", calls: 1, at: valid.updated_at }] },
    { ...valid, events: new Array(MAX_EVENTS + 1).fill({ idempotency_key: "x", type: "usage", provider: "gemini", calls: 1, at: valid.updated_at }) },
  ];
  for (const resources of cases) assert.throws(() => validateResourceLedger(resources), /Invalid state.resources|must be|required|free-tier-only|too many events|paid fallback|not recognized/);
});

test("accepts a usage event in the resources ledger", () => {
  const resources = resourcesWith({
    events: [{
      idempotency_key: "usage-1",
      type: "usage",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      calls: 1,
      input_tokens: 10,
      output_tokens: 5,
      at: new Date(NOW).toISOString(),
      failure_kind: null,
    }],
  });
  assert.equal(validateResourceLedger(resources), true);
});

test("derives the legacy quota view from the resources ledger", () => {
  assert.deepEqual(toLegacyQuota(resourcesWith()), {
    policy: "free-tier-only",
    daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
    monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
    last_error: null,
    retry_after: null,
  });
  const withFailure = resourcesWith({
    providers: {
      gemini: {
        ...resourcesWith().providers.gemini,
        retry_after: "2026-12-03T00:00:00.000Z",
        last_error: "wait",
      },
    },
  });
  assert.equal(toLegacyQuota(withFailure).retry_after, "2026-12-03T00:00:00.000Z");
  assert.equal(toLegacyQuota(withFailure).last_error, "wait");
  assert.equal(toLegacyQuota(createResources({ now: NOW })).retry_after, null);
});

test("saves atomically, preserves mode 0600, and round-trips", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  const state = migrateState(legacyState(), { now: NOW });
  try {
    await saveStateAtomic(file, state, { now: NOW });
    const loaded = await loadState(file, { now: NOW });
    assert.deepEqual(loaded, state);
    const stat = await fs.stat(file);
    assert.equal(stat.mode & 0o777, 0o600);
    assert.deepEqual(await fs.readdir(directory), ["state.json"]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("does not write invalid state", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  try {
    await assert.rejects(saveStateAtomic(file, { schema_version: 1, resources: null }, { now: NOW }), /state.resources/);
    await assert.rejects(fs.stat(file), /ENOENT/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects state that exceeds the checkpoint byte budget", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  const state = migrateState(legacyState(), { now: NOW });
  state.padding = "x".repeat(MAX_STATE_BYTES);
  try {
    await assert.rejects(saveStateAtomic(file, state, { now: NOW }), /exceeds/);
    await assert.rejects(fs.stat(file), /ENOENT/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects an oversized state file when loading", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  try {
    await fs.writeFile(file, "x".repeat(MAX_STATE_BYTES + 1));
    await assert.rejects(loadState(file, { now: NOW }), /exceeds/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("loads and migrates a legacy state file", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  try {
    await fs.writeFile(file, JSON.stringify(legacyState()));
    const loaded = await loadState(file, { now: NOW });
    assert.ok(loaded.resources);
    assert.equal(loaded.resources.policy, "free-tier-only");
    assert.equal(validateState(loaded), true);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects malformed JSON when loading state", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resource-state-"));
  const file = path.join(directory, "state.json");
  try {
    await fs.writeFile(file, "{not json");
    await assert.rejects(loadState(file, { now: NOW }), /Unexpected|JSON/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("the committed state.json is valid and includes resources", async () => {
  const committed = JSON.parse(await fs.readFile(path.join(process.cwd(), ".github/agents/state.json"), "utf8"));
  assert.equal(validateState(committed), true);
  assert.equal(committed.resources.policy, "free-tier-only");
  assert.equal(committed.resources.providers.gemini.limits, null);
  assert.equal(committed.quota.policy, "free-tier-only");
});
