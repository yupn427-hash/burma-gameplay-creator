# Voice Over staging environment

This is a separate test deployment target for the Voice Over Creator work. It is **not yet a standalone Voice Over-only application build**: the current repository build still packages the shared app shell and routes. Do not describe it as a fully isolated Voice Over product until route-level isolation is implemented and tested.

## Staging-only resources

- Cloudflare Worker name: `burma-gameplay-creator-staging`
- Supabase staging project: `guvdlrxltzaudonzddxp`
- Supabase staging URL: `https://guvdlrxltzaudonzddxp.supabase.co`
- No production database rows, auth users, Storage objects, or secrets were copied.
- The existing staging database baseline includes unrelated creator/gameplay tables. They are not required by the Voice Over history feature and must not be expanded or migrated for Voice Over without a separately reviewed need.

Voice Over project history is browser-local in the current implementation. Do not add a new database table or Storage bucket just for Voice Over history.

## Build

Run `bun run build:staging` with build-environment values:

- `STAGING_SUPABASE_URL`: staging project's API URL
- `STAGING_SUPABASE_PUBLISHABLE_KEY`: staging project's publishable key (never a service-role or secret key)

The build uses Vite's staging mode and writes a separate Worker name. It reconstructs Worker vars to contain only `BGC_ENVIRONMENT=staging`, retains only the Workers AI binding, removes known non-AI bindings, and fails on unknown top-level Wrangler config keys so new generated config fields receive review. It does not deploy.

The ordinary production build and root production Supabase config are unchanged.

## Runtime configuration

The shared app's server auth middleware reads `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Configure these as **staging project values only** on the staging Worker when it is provisioned. Never reuse production values.

Do not add `SUPABASE_SERVICE_ROLE_KEY` unless a reviewed staging route demonstrably requires the admin client; prefer the publishable key plus user JWT/RLS. Never place a service-role key in Vite variables or browser code.

The Voice Over API additionally requires Cloudflare Access owner-only protection and the Gemini TTS key. Configure only on the staging Worker:
- Variables: `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_ACCESS_OWNER_EMAIL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`
- Secret: `GEMINI_API_KEY` (TTS only)
- Workers AI binding: `AI` (script generation only)

No Gemini text generation, paid provider, provider fallback, or automatic billing upgrade is permitted.

## Database migration warning

The repository's historical production migration inventory does not fully reconcile. The staging base schema was applied separately and recorded as version `20261204140549`. Do not run `supabase db push` until migration history is reconciled. No SQL was applied to production.

No Storage bucket is provisioned for Voice Over. The current Voice Over history is browser-local and generated audio is not stored server-side.

## Safety boundary

Do not attach production KV, R2, Durable Object, service, queue, Cron, or other production bindings. The staging build does not deploy. Do not use the production deploy workflow for staging. Production, `main`, and the existing production Worker remain unchanged.
