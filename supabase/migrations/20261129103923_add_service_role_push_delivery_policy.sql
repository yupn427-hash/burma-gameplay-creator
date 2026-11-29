drop policy if exists "Service role manages push deliveries" on public.push_notification_deliveries;
create policy "Service role manages push deliveries"
on public.push_notification_deliveries
for all to service_role
using (true)
with check (true);
