const SOURCES = Object.freeze([
  { id: "gemini-api-changelog", label: "Google Gemini API changelog", url: "https://ai.google.dev/gemini-api/docs/changelog" },
  { id: "gemini-api-models", label: "Google Gemini API models", url: "https://ai.google.dev/gemini-api/docs/models" },
  { id: "gemini-api-pricing", label: "Google Gemini API pricing and free-tier limits", url: "https://ai.google.dev/gemini-api/docs/pricing" },
  { id: "cloudflare-workers-changelog", label: "Cloudflare Workers changelog", url: "https://developers.cloudflare.com/changelog/" },
  { id: "cloudflare-workers-limits", label: "Cloudflare Workers platform limits", url: "https://developers.cloudflare.com/workers/platform/limits/" },
  { id: "supabase-changelog", label: "Supabase changelog", url: "https://supabase.com/changelog" },
]);
const ALLOWED_HOSTS = new Set(["ai.google.dev", "developers.cloudflare.com", "supabase.com"]);
const MAX_SOURCE_BYTES = 48 * 1024;
const MAX_SOURCE_CHARS = 3500;
const MAX_REDIRECTS = 2;
const TIMEOUT_MS = 7000;
function header(response, name) {
  return response?.headers?.get?.(name) || response?.headers?.[name.toLowerCase()] || "";
}
function stripMarkup(value) {
  return String(value)
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&#x27;/gi, "'")
    .replace(/\s+/g, " ").trim();
}
async function readBoundedBody(response) {
  if (response.body?.getReader) {
    const reader = response.body.getReader(), chunks = [];
    let total = 0, truncated = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const remaining = MAX_SOURCE_BYTES - total;
      if (value.byteLength > remaining) {
        chunks.push(value.slice(0, Math.max(0, remaining)));
        total += Math.max(0, remaining);
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value); total += value.byteLength;
      if (total >= MAX_SOURCE_BYTES) { truncated = true; await reader.cancel().catch(() => {}); break; }
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { text: new TextDecoder().decode(bytes), truncated };
  }
  const bytes = Buffer.from(await response.text(), "utf8");
  return { text: bytes.subarray(0, MAX_SOURCE_BYTES).toString("utf8"), truncated: bytes.byteLength > MAX_SOURCE_BYTES };
}
function unavailable(source, status, error = "") {
  return { id: source.id, label: source.label, url: source.url, status, error: error || undefined, content: "" };
}
async function fetchSource(source, fetchImpl) {
  let currentUrl = source.url;
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const response = await fetchImpl(currentUrl, {
        method: "GET", redirect: "manual",
        headers: { Accept: "text/html,application/xhtml+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.1", "User-Agent": "burma-gameplay-creator-research/1.0" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = header(response, "location");
        if (!location) return unavailable(source, "unavailable", "redirect_without_location");
        const next = new URL(location, currentUrl);
        if (next.protocol !== "https:" || !ALLOWED_HOSTS.has(next.hostname)) return unavailable(source, "blocked_redirect", "redirect_outside_official_allowlist");
        if (redirects === MAX_REDIRECTS) return unavailable(source, "unavailable", "redirect_limit_exceeded");
        currentUrl = next.href; continue;
      }
      if (!response.ok) return unavailable(source, "unavailable", "http_" + response.status);
      const contentType = String(header(response, "content-type")).toLowerCase();
      if (contentType && !/(text\/html|application\/(xhtml\+xml|atom\+xml|xml|json))/.test(contentType)) return unavailable(source, "unsupported_content_type");
      const body = await readBoundedBody(response);
      const titleMatch = body.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? stripMarkup(titleMatch[1]).slice(0, 180) : source.label;
      const plain = stripMarkup(body.text), content = plain.slice(0, MAX_SOURCE_CHARS);
      if (!content) return unavailable(source, "unavailable", "empty_document");
      return { id: source.id, label: source.label, url: source.url, status: "ok", title, content, truncated: body.truncated || plain.length > MAX_SOURCE_CHARS };
    }
  } catch (error) {
    return unavailable(source, "unavailable", error?.name === "TimeoutError" ? "timeout" : "fetch_failed");
  }
  return unavailable(source, "unavailable", "redirect_limit_exceeded");
}
/** Fetch a fixed set of official public changelog/model pages without API keys or paid search tools. */
export async function fetchOfficialResearchSources({ fetchImpl = fetch, now = Date.now() } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required.");
  return { retrieved_at: new Date(now).toISOString(), method: "fixed-official-public-get", sources: await Promise.all(SOURCES.map((source) => fetchSource(source, fetchImpl))) };
}
