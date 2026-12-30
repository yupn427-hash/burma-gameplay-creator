# Migrations

- New migrations must use a unique `YYYYMMDDHHMMSS_name.sql` timestamp that
  sorts after every existing migration. Check for collisions before adding.
- Known historical collision: two files share the `20261201090000` prefix
  (`add_ai_learning_memory_vector_rpcs` and
  `add_ai_learning_memory_vector_search`). Do not rename them; they are part
  of the applied history and renaming would break migration tracking.
- `20261231002000_backfill_ai_usage_and_prompt_tables.sql` records tables
  that already existed in production (schema drift). It is idempotent and
  changes nothing when run against production.
- Tables that exist in production but are not used by the app
  (`gameplay_video_cleanup_state`, `moba_video_discovery_cache`,
  `tiktok_accounts`, `tiktok_video_stats`, `video_reviews`) intentionally
  have no backfill migration; they are removal candidates, not schema to
  reproduce.
