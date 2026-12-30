# MY GAMING AI AGENT — Burma Gameplay Creator

Burmese-first web app for gaming content creators. Live at
<https://burma-gameplay-creator.yupn427.workers.dev>.

## Features

- **Creator Studio** (`/ideas`) — AI-generated content packages: title options,
  thumbnail text, hook, recording sequence, full script, caption, 8 hashtags,
  CTA, and TikTok / Facebook Reels versions. Five packages per generation,
  in Burmese or English.
- **Voice-over** (`/voiceover`) — turn a script into downloadable audio.
  Burmese speech runs locally in the browser with the SagaPyaw ONNX model
  (no API key, no quota); Gemini TTS is available as a higher-quality option.
  Ready-to-use Burmese scripts (3 variants per template) are generated from
  verified hero data without an AI call, and AI-written scripts are grounded
  in the same verified facts.
- **Hero Encyclopedia** (`/encyclopedia`) — hero data for **Dota 2**,
  **Mobile Legends: Bang Bang**, and **Honor of Kings (Global)** only:
  role/lane, skills, builds, counters, and stats, with a Burmese / English
  language switch. Data comes from code-based game-data sources
  (dotaconstants CDN + OpenDota, MLBBDex, HOKMeta/Camp HOK), cached at the
  edge — searching heroes uses no AI quota. See
  [docs/hero-encyclopedia-guide.md](docs/hero-encyclopedia-guide.md).
- **Saved** (`/saved`) — content packages saved to your account.
- **Settings** (`/settings`) — creator profile, language, appearance, and
  TikTok account connection (send videos to TikTok drafts).
- Home page with a rotating AI Game Spotlight of heroes from all three games.

Auth and data are backed by Supabase; AI features go through a server-side
router with per-user usage limits.

## Development

Requires [Bun](https://bun.sh).

```sh
bun install --frozen-lockfile
bun run dev        # http://localhost:3000
bun run build      # production build (Cloudflare Worker output)
bun run test       # vitest
bun run lint       # eslint
```

Copy `.env.example` to `.env` and fill in values for local development.
Never commit real secret values.

## Deploy

Production runs on **Cloudflare Workers**. Merging to `main` triggers
**Cloudflare Workers Builds**, which builds and deploys to production
automatically. Verify after a merge:

```sh
curl https://burma-gameplay-creator.yupn427.workers.dev/health
```

Database schema lives in `supabase/migrations/` (see
`supabase/migrations/README.md` — migration timestamps must be unique).
Apply a new migration to production before merging code that depends on it.

## Environment variables

Names only — set values in Cloudflare (Worker secrets/vars) and in your
local `.env`; see `.env.example` for the full list.

| Group | Variables |
| --- | --- |
| AI providers | `GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` |
| AI routing / models | `AI_PROVIDER`, `AI_PROVIDER_FAST`, `AI_PROVIDER_REASONING`, `AI_PROVIDER_CREATIVE`, `AI_FALLBACK_PROVIDERS`, `AI_MODEL`, `AI_MODEL_FAST`, `AI_MODEL_REASONING`, `AI_MODEL_CREATIVE`, `GEMINI_MODEL`, `GEMINI_MODEL_FAST`, `GEMINI_MODEL_REASONING`, `GEMINI_MODEL_CREATIVE`, `OPENAI_MODEL`, `OPENAI_MODEL_FAST`, `OPENAI_MODEL_REASONING`, `OPENAI_MODEL_CREATIVE`, `OPENROUTER_MODEL`, `OPENROUTER_MODEL_FAST`, `OPENROUTER_MODEL_REASONING`, `OPENROUTER_MODEL_CREATIVE`, `AI_PEER_REVIEW_ENABLED`, `GEMINI_INPUT_USD_PER_MILLION`, `GEMINI_OUTPUT_USD_PER_MILLION` |
| Web research | `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `WEB_SEARCH_ENABLED` |
| Supabase | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| AI limits / admin | `AI_USAGE_ADMIN_EMAILS`, `AI_DAILY_REQUEST_LIMIT`, `AI_MONTHLY_REQUEST_LIMIT`, `AI_ANON_MINUTE_LIMIT`, `AI_ANON_DAILY_LIMIT`, `AI_CRON_TEST_TOKEN` |
| TikTok | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`, `TIKTOK_SANDBOX_CLIENT_KEY`, `TIKTOK_SANDBOX_CLIENT_SECRET`, `TIKTOK_SANDBOX_REDIRECT_URI`, `TIKTOK_VIDEO_LIST_ENABLED` |

`SUPABASE_SERVICE_ROLE_KEY`, provider API keys, and TikTok client secrets are
server-only and must never be exposed to the browser.
