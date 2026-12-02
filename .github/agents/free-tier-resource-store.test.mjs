import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  hydrateAgentState,
  readAgentState,
  writeAgentStateAtomic,
} from "./free-tier-resource-store.mjs";

const now = Date.parse("2026-12-03T10:00:00.000Z");

function legacyState() {
  return {
    schema_version: 1,
    organization: "autonomous-ai-software-organization",
    quota: {
      policy: "free-tier-only",
      daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
      monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
      last_error: null,
      retry_after: null,
    },
  };
}

test("hydrates old state with an empty provider-neutral resource ledger", () => {
  const state = hydrateAgentState(legacyState(), { now });
  assert.equal(state.resources.schema_version, 1);
  assert.equal(state.resources.policy, "free-tier-only");
  assert.deepEqual(state.resources.providers, {});
  assert.equal(state.quota.policy, "free-tier-only");
});

test("migrates a legacy Gemini retry wait without losing its retry timestamp", () => {
  const state = legacyState();
  state.quota.last_error = "daily quota exhausted";
  state.quota.retry_after = "2026-12-04T00:00:00.000Z";
  const migrated = hydrateAgentState(state, { now });
  assert.equal(migrated.resources.providers.gemini.status, "rate_limited");
  assert.equal(migrated.resources.providers.gemini.retry_after, state.quota.retry_after);
  assert.equal(migrated.quota.last_error, state.quota.last_error);
});

test("fails closed when a legacy error has no retry time", () => {
  const state = legacyState();
  state.quota.last_error = "unclassified provider error";
  const migrated = hydrateAgentState(state, { now });
  assert.equal(migrated.resources.providers.gemini.status, "blocked");
});

test("does not silently replace a malformed existing resource ledger", () => {
  const state = legacyState();
  state.resources = { schema_version: 99, policy: "free-tier-only", providers: {}, recent_call_ids: [], updated_at: new Date(now).toISOString() };
  assert.throws(() => hydrateAgentState(state, { now }), /schema/);
});

test("rejects invalid root state and unsupported legacy policy", () => {
  assert.throws(() => hydrateAgentState([], { now }), /state schema/);
  const state = legacyState();
  state.quota.policy = "paid-fallback";
  assert.throws(() => hydrateAgentState(state, { now }), /not free-tier-only/);
});

test("reads and atomically writes state with a resource ledger round trip", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "agent-state-"));
  const filePath = path.join(directory, "state.json");
  try {
    await fs.writeFile(filePath, JSON.stringify(legacyState()), "utf8");
    const loaded = await readAgentState(filePath, { now });
    assert.ok(loaded.resources);
    loaded.resources.providers.gemini = {
      status: "unknown",
      model: null,
      usage: {
        daily: { period: "2026-12-03", calls: 0, input_tokens: 0, output_tokens: 0 },
        monthly: { period: "2026-12", calls: 0, input_tokens: 0, output_tokens: 0 },
      },
      limits: { daily: null, monthly: null },
      retry_after: null,
      last_failure: null,
      updated_at: new Date(now).toISOString(),
    };
    const saved = await writeAgentStateAtomic(filePath, loaded, { now: now + 1000 });
    const reread = await readAgentState(filePath, { now: now + 1000 });
    assert.equal(reread.resources.updated_at, saved.resources.updated_at);
    assert.equal(reread.resources.providers.gemini.status, "unknown");
    assert.deepEqual(await fs.readdir(directory), ["state.json"]);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects invalid JSON instead of resetting state", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "agent-state-invalid-"));
  const filePath = path.join(directory, "state.json");
  try {
    await fs.writeFile(filePath, "{broken", "utf8");
    await assert.rejects(() => readAgentState(filePath, { now }), /invalid JSON/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
