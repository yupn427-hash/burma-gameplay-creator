-- Keep the privileged helper functions callable only by service_role.
-- The Edge Function uses Supabase's service key; API-key auth does not always
-- populate the legacy request.jwt.claim.role setting.
create or replace function public.get_web_push_config()
returns jsonb
language sql
security definer
set search_path = pg_catalog, vault
as $$
  select jsonb_build_object(
    'public_key', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_vapid_public' limit 1),
    'private_key', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_vapid_private' limit 1),
    'cron_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_cron_secret' limit 1)
  );
$$;
revoke all on function public.get_web_push_config() from public, anon, authenticated;
grant execute on function public.get_web_push_config() to service_role;

create or replace function public.claim_web_push_delivery(p_plan_id uuid, p_subscription_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  claimed boolean;
begin
  insert into public.push_notification_deliveries (plan_id, subscription_id, status, attempts, updated_at)
  values (p_plan_id, p_subscription_id, 'processing', 1, now())
  on conflict (plan_id, subscription_id) do update
    set status = 'processing',
        attempts = public.push_notification_deliveries.attempts + 1,
        last_error = null,
        updated_at = now()
    where public.push_notification_deliveries.status <> 'sent'
      and (
        public.push_notification_deliveries.status <> 'processing'
        or public.push_notification_deliveries.updated_at < now() - interval '10 minutes'
      )
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;
revoke all on function public.claim_web_push_delivery(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_web_push_delivery(uuid, uuid) to service_role;
