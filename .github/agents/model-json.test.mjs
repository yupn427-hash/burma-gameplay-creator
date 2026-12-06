import test from "node:test";
import assert from "node:assert/strict";
import { parseModelJsonObject } from "./model-json.mjs";

test("parses a raw JSON object", () => {
  assert.deepEqual(parseModelJsonObject('{"ok":true}'), { ok: true });
});

test("parses a single fenced JSON object", () => {
  assert.deepEqual(parseModelJsonObject('```json\n{"ok":true}\n```'), { ok: true });
});

test("strips a UTF-8 BOM before parsing", () => {
  assert.deepEqual(parseModelJsonObject('\uFEFF{"ok":true}'), { ok: true });
});

test("rejects truncated JSON without fabricating missing content", () => {
  assert.throws(() => parseModelJsonObject('{"ok":'), /malformed JSON/);
});

test("rejects prose-wrapped JSON rather than guessing at an object boundary", () => {
  assert.throws(() => parseModelJsonObject('Here is the result: {"ok":true}'), /malformed JSON/);
});

test("rejects arrays and scalar JSON because agent contracts require objects", () => {
  assert.throws(() => parseModelJsonObject('[]'), /top-level JSON value must be an object/);
  assert.throws(() => parseModelJsonObject('"hello"'), /top-level JSON value must be an object/);
});

test("reports JSON syntax diagnostics without echoing response contents", () => {
  assert.throws(
    () => parseModelJsonObject('{"ok": truX}'),
    (error) => /malformed JSON/.test(error.message) && /position|unexpected|expected/i.test(error.message) && !error.message.includes('truX'),
  );
});
