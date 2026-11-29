-- Background Web Push reminders for Posting Planner.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.web_push_subscriptions enable row level security;
grant select, insert, update, delete on public.web_push_subscriptions to authenticated;
grant all on public.web_push_subscriptions to service_role;

drop policy if exists "Users manage own web push subscriptions" on public.web_push_subscriptions;
create policy "Users manage own web push subscriptions"
on public.web_push_subscriptions
for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create table if not exists public.push_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.posting_plans(id) on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions(id) on delete cascade,
  status text not null default 'processing' check (status in ('processing', 'sent', 'failed')),
  attempts integer not null default 1,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (plan_id, subscription_id)
);

alter table public.push_notification_deliveries enable row level security;
revoke all on public.push_notification_deliveries from anon, authenticated;
grant all on public.push_notification_deliveries to service_role;

create or replace function public.get_web_push_config()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, vault
as $$
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'not authorized';
  end if;
  return jsonb_build_object(
    'public_key', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_vapid_public' limit 1),
    'private_key', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_vapid_private' limit 1),
    'cron_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'web_push_cron_secret' limit 1)
  );
end;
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
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'not authorized';
  end if;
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

create index if not exists web_push_subscriptions_user_idx
  on public.web_push_subscriptions(user_id);
create index if not exists push_notification_deliveries_status_idx
  on public.push_notification_deliveries(status, updated_at);
