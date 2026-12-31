import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./task-queue.mjs", import.meta.url));
const SCHEMA_PATH = new URL("./task-schema.json", import.meta.url);
const baseTask = (id, extra = {}) => ({
  id, title: id, description: "test task", status: "queued", priority: 1,
  dependencies: [], attempt_count: 0, created_at: "2026-12-01T00:00:00.000Z",
  retry_after: null, checkpoint: "initial", acceptance_criteria: ["works"], ...extra,
});
async function fixture(tasks) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-queue-schema-"));
  await fs.mkdir(path.join(root, ".github/agents"), { recursive: true });
  await fs.writeFile(path.join(root, ".github/agents/tasks.json"), JSON.stringify({ schema_version: 1, tasks }));
  await fs.writeFile(path.join(root, ".github/agents/state.json"), JSON.stringify({ schema_version: 1 }));
  return root;
}
function run(root, ...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: "utf8" });
}
test("publishes a versioned machine-readable task schema", async () => {
  const schema = JSON.parse(await fs.readFile(SCHEMA_PATH, "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(schema.required, ["schema_version", "tasks"]);
  assert.ok(schema.$defs.task.required.includes("attempt_count"));
  assert.ok(schema.$defs.task.required.includes("checkpoint"));
  assert.ok(schema.$defs.task.properties.status.enum.includes("cancelled"));
});
test("accepts a task that satisfies the queue contract", async (t) => {
  const root = await fixture([baseTask("valid-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "list");
  assert.equal(result.status, 0, result.stderr);
});
for (const [name, task, pattern] of [
  ["title", baseTask("missing-title", { title: " " }), /Invalid title/],
  ["description", baseTask("missing-description", { description: "" }), /Invalid description/],
  ["priority", baseTask("bad-priority", { priority: "high" }), /Invalid priority/],
  ["attempt count", baseTask("bad-attempt", { attempt_count: -1 }), /Invalid attempt_count/],
  ["created timestamp", baseTask("bad-created", { created_at: "yesterday" }), /Invalid created_at/],
  ["retry timestamp", baseTask("bad-retry", { retry_after: "tomorrow" }), /Invalid retry_after/],
  ["checkpoint", baseTask("missing-checkpoint", { checkpoint: "" }), /Invalid checkpoint/],
  ["acceptance criteria", baseTask("bad-criteria", { acceptance_criteria: [] }), /Invalid acceptance_criteria/],
]) {
  test("rejects malformed task " + name, async (t) => {
    const root = await fixture([task]);
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const result = run(root, "list");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, pattern);
  });
}
test("rejects a queue with an invalid updated timestamp", async (t) => {
  const root = await fixture([baseTask("valid-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, ".github/agents/tasks.json");
  await fs.writeFile(file, JSON.stringify({ schema_version: 1, updated_at: "bad", tasks: [baseTask("valid-task")] }));
  const result = run(root, "list");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid queue updated_at/);
});
