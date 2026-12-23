import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const fixture = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), ".github/agents/fixtures/terminal-empty-command.json"), "utf8"),
);

test("TerminalAction contract requires a command", () => {
  assert.ok(fixture.schema.required.includes("command"));
  assert.equal(fixture.schema.properties.command.type, "string");
  assert.equal(fixture.schema.additionalProperties, false);
});

test("an empty terminal tool call is rejected as retryable and never executed", () => {
  assert.equal(fixture.action.kind, "ActionEvent");
  assert.equal(fixture.action.tool_name, "terminal");
  assert.equal(fixture.action.tool_call.arguments, "{}");
  assert.equal(fixture.action.action, null);
  assert.equal(fixture.error.kind, "AgentErrorEvent");
  assert.equal(fixture.error.tool_name, "terminal");
  assert.equal(fixture.error.tool_call_id, fixture.action.tool_call.id);
  assert.deepEqual(fixture.error.validation_errors, [{ type: "missing", loc: ["command"] }]);
  assert.equal(fixture.error.classification.retryable, true);
  assert.equal(fixture.observation, null);
  assert.equal(fixture.next_action.kind, "ActionEvent");
  assert.notEqual(fixture.next_action.tool_call.id, fixture.action.tool_call.id);
  assert.match(fixture.next_action.tool_call.arguments, /"command"/);
});
