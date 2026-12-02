import test from "node:test";
import assert from "node:assert/strict";
import { fetchOfficialResearchSources } from "./external-research.mjs";
function response({ status = 200, contentType = "text/html; charset=utf-8", body = "<html><title>Official</title><body>Current release notes</body></html>", location = "" } = {}) {
  return { status, ok: status >= 200 && status < 300, headers: { get: (name) => name === "content-type" ? contentType : name === "location" ? location : "" }, text: async () => body };
}
test("fetches only fixed official public sources with bounded anonymous GETs", async () => {
  const calls = [];
  const result = await fetchOfficialResearchSources({ now: Date.parse("2026-12-02T05:00:00.000Z"), fetchImpl: async (url, options) => { calls.push({ url, options }); return response(); } });
  assert.equal(result.method, "fixed-official-public-get");
  assert.equal(result.sources.length, 4);
  assert.ok(result.sources.every((source) => source.status === "ok"));
  assert.ok(calls.every(({ options }) => options.method === "GET" && options.redirect === "manual"));
  assert.ok(calls.every(({ options }) => !("x-goog-api-key" in options.headers)));
  assert.ok(calls.every(({ url }) => /^https:\/\/(ai\.google\.dev|developers\.cloudflare\.com|supabase\.com)\//.test(url)));
});
test("extracts readable text while removing script and style content", async () => {
  const result = await fetchOfficialResearchSources({ fetchImpl: async () => response({ body: "<html><title>Model docs</title><style>hidden-css</style><script>bad()</script><body>Gemini model update &amp; API change</body></html>" }) });
  assert.equal(result.sources[0].title, "Model docs");
  assert.match(result.sources[0].content, /Gemini model update & API change/);
  assert.doesNotMatch(result.sources[0].content, /hidden-css|bad\(\)/);
});
test("blocks redirects to hosts outside the official allowlist", async () => {
  let calls = 0;
  const result = await fetchOfficialResearchSources({ fetchImpl: async () => { calls++; return response({ status: 302, location: "https://attacker.example/prompt" }); } });
  assert.equal(calls, 4);
  assert.ok(result.sources.every((source) => source.status === "blocked_redirect"));
  assert.ok(result.sources.every((source) => source.content === ""));
});
test("bounds downloaded bytes and extracted characters", async () => {
  const huge = "<title>Huge</title><body>" + "Release note ".repeat(12000) + "</body>";
  const result = await fetchOfficialResearchSources({ fetchImpl: async () => response({ body: huge }) });
  assert.ok(result.sources.every((source) => source.content.length <= 3500));
  assert.ok(result.sources.every((source) => source.truncated === true));
});
test("network failures degrade to unavailable sources without failing research", async () => {
  const result = await fetchOfficialResearchSources({ fetchImpl: async () => { throw new Error("network failure"); } });
  assert.ok(result.sources.every((source) => source.status === "unavailable"));
  assert.ok(result.sources.every((source) => source.content === ""));
});
