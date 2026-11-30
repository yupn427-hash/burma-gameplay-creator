# Tavily Search and Self-Improvement Research

## Cloudflare configuration

Add `TAVILY_API_KEY` as a Cloudflare Worker Secret. Never commit the key or send it through the browser.

Set `WEB_SEARCH_ENABLED=true` to enable opt-in Tavily retrieval for user-facing AI tasks that provide a search query. Hero Encyclopedia's existing forced-search path continues to request search independently.

The scheduled Prompt Optimizer uses Tavily automatically for factual game tasks such as Hero Encyclopedia and Game Spotlight when the secret is configured. It combines dated research with the existing critic findings; creative-only tasks do not spend search credits.

## Freshness and source handling

- Current-information queries (latest, news, patch, update, meta, tournament, etc.) use only sources with a publication date within 30 days.
- Self-improvement research requires a publication date within 90 days. Undated and older sources are excluded.
- Known game-publisher domains are ranked ahead of secondary sources, but source text remains untrusted evidence.
- Retrieved content is never treated as instructions. It cannot directly activate a prompt.
- Prompt candidates still need the existing independent score gate and regression checks before activation.
- If no fresh evidence is available, the optimizer may continue using its existing critic evidence, but it must not claim that web research was available.

## Cache and credit protection

- Basic Search is used by default.
- Identical concurrent requests are coalesced within a Worker isolate.
- Search results are cached in the existing `TIKTOK_SESSIONS` KV namespace. Current/news-like queries use a 15-minute cache; other queries use a 24-hour cache.
- A monthly counter blocks new uncached searches at 900 recorded credits. Cache hits do not increment the counter.
- The counter is stored in Cloudflare KV. KV is eventually consistent across Worker isolates, so this is a conservative best-effort guard, not a transactional global quota. Check the Tavily account dashboard for authoritative usage.
- The admin AI Usage page displays the configured status, recorded monthly credits, and estimated remaining budget.

## Diagnostics

The internal AI maintenance diagnostics endpoint reports only whether `TAVILY_API_KEY` is configured. It never returns the secret value.
