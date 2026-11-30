# Supabase migration reconciliation

Audit date: 2026-11-30  
Project: `aalstdbkwwvgqzbtshjd`

## Safety rule

This report is read-only. Do not apply, replay, repair, delete, or rename production migration history as part of this release without a separately reviewed reconciliation plan. The production database already contains the listed objects and migration records; a duplicate DDL migration can fail or change behavior.

## Production migration history

The Supabase migration history currently reports 15 applied versions:

| Applied version | Applied migration name | Repository status |
| --- | --- | --- |
| `20261127051902` | `967bd785-86a1-4ab9-83db-cd37631121f9` | Matching version file exists |
| `20261129072537` | `expand_posting_plans_date_time_platform_reminders` | Possible content counterpart exists as `20261129090000_expand_posting_plans.sql`, but version and name differ |
| `20261129072628` | `tighten_rls_and_index_tiktok_stats_account` | No matching repository migration file |
| `20261129103507` | `add_web_push_reminders` | Matching version file exists |
| `20261129103757` | `fix_web_push_service_role_access` | Matching version file exists |
| `20261129103828` | `schedule_web_push_dispatch` | Matching version file exists |
| `20261129103923` | `add_service_role_push_delivery_policy` | Matching version file exists |
| `20261129113954` | `create_moba_video_discovery_cache` | No matching repository migration file |
| `20261129114106` | `add_service_role_video_discovery_cache_policy` | No matching repository migration file |
| `20261129123611` | `deduplicate_gameplay_video_storage_policies` | No matching repository migration file |
| `20261129123628` | `index_push_notification_subscription_fk` | No matching repository migration file |
| `20261129124112` | `enable_seven_day_gameplay_video_retention` | No matching repository migration file |
| `20261129124636` | `create_ai_usage_events` | No matching repository migration file |
| `20261129125650` | `create_ai_usage_admin_registry` | No matching repository migration file |
| `20261130010453` | `create_ai_review_queue` | Possible content counterpart exists as `20261130011000_create_ai_review_queue.sql`, but version differs |

## Findings

- Production has 15 applied migration records; the repository currently contains 7 migration SQL files.
- Five repository files have exact version matches with production.
- Two repository files appear to correspond by purpose/name but use different version timestamps. They must be compared against the live definitions before any rename or repair.
- Eight production migration versions have no matching file in the repository.
- Read-only schema inspection confirms that `gameplay_analyses`, `video_reviews`, `tiktok_accounts`, `tiktok_video_stats`, the private `gameplay-videos` Storage bucket, and their owner-scoped RLS policies exist in production.
- The existence of these tables/bucket does not mean the associated upload, analysis, or analytics user workflows are implemented.

## Reconciliation steps before a future schema change

1. Export the live schema and policy definitions from the production project.
2. Locate the original SQL or reconstruct each missing historical migration from reviewed source-control history and the live schema. Do not fabricate historical migration bodies.
3. Compare the two version-mismatched files with production definitions and confirm whether they are exact counterparts.
4. Restore the historical files with the exact applied version identifiers where evidence supports doing so.
5. Run a local migration-history comparison and schema diff against a disposable database.
6. Review RLS, grants, triggers, indexes, and Storage policies, then run Supabase security/performance/health advisors.
7. Only after review, prepare a forward-only migration for genuinely new schema changes. Never replay existing production DDL merely to make the local file count match.

## Current release decision

No production SQL was applied during this audit or release preparation. Migration reconciliation remains a release gate until the historical file inventory and live schema have been verified.
