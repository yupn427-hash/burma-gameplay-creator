import test from "node:test";
import assert from "node:assert/strict";
import { normalizeGeneratedFileContent } from "./normalize-generated-content.mjs";

test("removes trailing spaces and tabs from generated source files", () => {
  assert.equal(normalizeGeneratedFileContent("src/example.tsx", "const x = 1;  \\n\\t\\n"), "const x = 1;\\n\\n");
});

test("normalizes CRLF and removes trailing whitespace from code", () => {
  assert.equal(normalizeGeneratedFileContent("src/example.css", "a {  \\r\\n  color: red;\\t\\r\\n}"), "a {\\n  color: red;\\n}");
});

test("preserves Markdown trailing spaces used for hard line breaks", () => {
  const markdown = "first line  \\nsecond line\\n";
  assert.equal(normalizeGeneratedFileContent("docs/example.md", markdown), markdown);
});

test("rejects malformed input", () => {
  assert.throws(() => normalizeGeneratedFileContent("src/a.ts", null), TypeError);
});
