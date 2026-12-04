# Isolated staging environment

This branch targets the dedicated Supabase staging project only.

- Supabase project: `guvdlrxltzaudonzddxp`
- Supabase URL: `https://guvdlrxltzaudonzddxp.supabase.co`
- Supabase project ID in `supabase/config.toml`: staging project ID
- The staging database contains only the base creator schema (profiles, gameplay analyses, saved highlights, and content ideas), with RLS enabled and owner-scoped policies.
- No production rows, auth users, Storage objects, service-role keys, or secrets were copied.

## Build isolation

Use `bun run build:staging` with these environment variables supplied by the build environment:

- `STAGING_SUPABASE_URL`: staging project's API URL
- `STAGING_SUPABASE_PUBLISHABLE_KEY`: staging project's `sb_publishable_...` key

The staging build refuses to run without a valid staging URL and publishable key. It writes a separate Worker name (`burma-gameplay-creator-staging`), retains the Workers AI binding, and removes the production KV namespace, both production R2 buckets, and all scheduled Cron triggers. It does not deploy.

The regular `bun run build` and production Wrangler configuration are unchanged.

## Database migration warning

The repository's historical migration inventory does not fully reconcile with production. The staging base schema was applied directly to the staging project as migration `20261127051902_initial_creator_schema`; Supabase recorded its server-generated version as `20261204140549`.

Do not run `supabase db push` against staging until the staging migration directory and remote history are deliberately reconciled. This avoids replaying the production-era base migration or unrelated historical migrations. No migration or SQL was applied to production.

## Remaining manual Cloudflare setup

Before deploying the staging Worker, create/provision it in Cloudflare and configure:

- Cloudflare Access protection for the staging hostname (owner-only Allow policy).
- Worker variables: `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `CF_ACCESS_OWNER_EMAIL`.
- Worker secret: `GEMINI_API_KEY` (Gemini TTS only).
- Workers AI binding named `AI` for script generation.

Do not attach production KV/R2 resources. This staging build intentionally has no KV, R2, or Cron bindings. The existing production deploy workflow must not be used for staging.
