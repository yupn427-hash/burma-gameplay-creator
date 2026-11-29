-- Dispatch due Posting Planner reminders once per minute via Supabase Cron.
select cron.schedule(
  'web-push-reminder-dispatch',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://aalstdbkwwvgqzbtshjd.supabase.co/functions/v1/push-dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'web_push_cron_secret'
          limit 1
        )
      ),
      body := jsonb_build_object('triggered_at', now()),
      timeout_milliseconds := 10000
    ) as request_id;
  $job$
);
