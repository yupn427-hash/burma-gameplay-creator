import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const registryUrl = new URL("./specialist-registry.json", import.meta.url);

async function loadRegistry() {
  return JSON.parse(await readFile(registryUrl, "utf8"));
}

test("core Agent roles cover coordination, architecture, implementation, repair, independent review and release", async () => {
  const registry = await loadRegistry();
  const ids = registry.core_agents.map((agent) => agent.id);
  assert.deepEqual(ids, [
    "chief",
    "architect",
    "developer",
    "debugger",
    "independent_reviewer",
    "release_coordinator",
  ]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(registry.core_agents.every((agent) =>
    typeof agent.responsibility === "string" && agent.responsibility.trim().length > 20
  ));
});

test("specialist registry covers the full software engineering lifecycle and adjacent disciplines", async () => {
  const registry = await loadRegistry();
  const specialists = registry.on_demand_specialists;
  const ids = specialists.map((specialist) => specialist.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const required of [
    "research",
    "product_design",
    "frontend_mobile",
    "backend_api",
    "integrations",
    "database",
    "application_security",
    "test_engineering",
    "accessibility",
    "performance",
    "devops",
    "observability",
    "documentation",
    "data_engineering",
    "app_audit",
  ]) {
    assert.ok(ids.includes(required), "Missing specialist: " + required);
  }
  assert.ok(specialists.every((specialist) =>
    typeof specialist.trigger === "string" &&
    specialist.trigger.trim().length > 20 &&
    typeof specialist.authority === "string" &&
    specialist.authority.trim().length > 20
  ));
});

test("specialists remain advisory and cannot override independent QA, Security or Owner approval", async () => {
  const registry = await loadRegistry();
  const authorities = registry.on_demand_specialists.map((specialist) => specialist.authority).join("\n");
  assert.match(authorities, /advisory/i);
  assert.match(authorities, /Owner approval remains mandatory/);
  assert.match(authorities, /QA pass\/fail is determined by executable evidence/);
  assert.match(registry.handoff_policy.merge_and_deploy, /owner_only/);
  assert.equal(registry.release_policy.automatic_merge, false);
  assert.equal(registry.release_policy.automatic_production_deploy, false);
  assert.equal(registry.release_policy.release_agent, false);
});
