-- Phase 5 cleanup: drop tables for removed features (Subtitle Studio,
-- gameplay analysis/highlights, planner, Web Push, TikTok stats, video
-- reviews, gameplay-video cleanup and MOBA discovery cache).
-- Data was exported before this migration was applied.
drop table if exists public.subtitle_jobs;
drop table if exists public.gameplay_analyses;
drop table if exists public.saved_highlights;
drop table if exists public.posting_plans;
drop table if exists public.push_notification_deliveries;
drop table if exists public.web_push_subscriptions;
drop table if exists public.tiktok_accounts;
drop table if exists public.tiktok_video_stats;
drop table if exists public.video_reviews;
drop table if exists public.gameplay_video_cleanup_state;
drop table if exists public.moba_video_discovery_cache;
