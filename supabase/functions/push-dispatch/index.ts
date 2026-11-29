import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import webpush from "web-push";

type PushConfig = {
  public_key: string;
  private_key: string;
  cron_secret: string;
};

type PostingPlan = {
  id: string;
  user_id: string;
  planned_date: string;
  planned_time: string;
  content_title: string | null;
  platform: string;
  reminder_minutes: number;
  status: string;
};

type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timezone: string;
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Missing Supabase Edge Function environment variables.");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  global: {
    fetch: (input, init) => {
      const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
      if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
      if ((serviceRoleKey.startsWith("sb_secret_") || serviceRoleKey.startsWith("sb_publishable_")) &&
          headers.get("Authorization") === `Bearer ${serviceRoleKey}`) {
        headers.delete("Authorization");
      }
      headers.set("apikey", serviceRoleKey);
      return fetch(input, { ...init, headers });
    },
  },
  auth: { persistSession: false, autoRefreshToken: false },
});

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function localDateTimeToEpoch(date: string, time: string, timezone: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute, second = 0] = time.split(":").map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = desiredUtc;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]),
    );
    const representedUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    const adjustment = desiredUtc - representedUtc;
    if (adjustment === 0) break;
    guess += adjustment;
  }
  return guess;
}

function dateOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    const { data: configData, error: configError } = await supabase.rpc("get_web_push_config");
    if (configError || !configData) {
      console.error("Could not load Web Push configuration", configError?.message);
      return Response.json({ error: "Push service is not configured.", configCode: configError?.code ?? null, configStatus: configError?.status ?? null }, { status: 503 });
    }
    const config = configData as PushConfig;
    const suppliedSecret = request.headers.get("x-push-cron-secret") ?? "";
    if (!config.cron_secret || !constantTimeEqual(suppliedSecret, config.cron_secret)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!config.public_key || !config.private_key) {
      return Response.json({ error: "VAPID keys are not configured." }, { status: 503 });
    }

    const body = await request.json().catch(() => ({})) as { dry_run?: boolean };
    const dryRun = body.dry_run === true;
    webpush.setVapidDetails(
      "https://burma-gameplay-creator.yupn427.workers.dev",
      config.public_key,
      config.private_key,
    );

    const { data: plans, error: plansError } = await supabase
      .from("posting_plans")
      .select("id,user_id,planned_date,planned_time,content_title,platform,reminder_minutes,status")
      .in("status", ["planned", "ready"])
      .gt("reminder_minutes", 0)
      .gte("planned_date", dateOffset(-2))
      .lte("planned_date", dateOffset(2));
    if (plansError) throw plansError;

    const { data: subscriptions, error: subscriptionsError } = await supabase
      .from("web_push_subscriptions")
      .select("id,user_id,endpoint,p256dh,auth,timezone");
    if (subscriptionsError) throw subscriptionsError;

    const subscriptionsByUser = new Map<string, PushSubscriptionRow[]>();
    for (const subscription of (subscriptions ?? []) as PushSubscriptionRow[]) {
      const group = subscriptionsByUser.get(subscription.user_id) ?? [];
      group.push(subscription);
      subscriptionsByUser.set(subscription.user_id, group);
    }

    const now = Date.now();
    const retryWindowMs = 10 * 60_000;
    let candidates = 0;
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const plan of (plans ?? []) as PostingPlan[]) {
      const userSubscriptions = subscriptionsByUser.get(plan.user_id) ?? [];
      for (const subscription of userSubscriptions) {
        let dueAt: number;
        try {
          dueAt = localDateTimeToEpoch(
            plan.planned_date,
            plan.planned_time,
            subscription.timezone || "UTC",
          ) - plan.reminder_minutes * 60_000;
        } catch {
          skipped++;
          continue;
        }
        if (dueAt > now || dueAt <= now - retryWindowMs) continue;
        candidates++;
        if (dryRun) continue;

        const { data: claimed, error: claimError } = await supabase.rpc("claim_web_push_delivery", {
          p_plan_id: plan.id,
          p_subscription_id: subscription.id,
        });
        if (claimError) {
          console.error("Could not claim push delivery", claimError.message);
          failed++;
          continue;
        }
        if (!claimed) {
          skipped++;
          continue;
        }

        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            JSON.stringify({
              title: "Content Planner",
              body: `${plan.content_title || "Your planned post"} — ${plan.planned_time.slice(0, 5)}`,
              url: "/planner",
              tag: `posting-plan-${plan.id}`,
            }),
            { TTL: 3600 },
          );
          const { error: updateError } = await supabase
            .from("push_notification_deliveries")
            .update({ status: "sent", sent_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() })
            .eq("plan_id", plan.id)
            .eq("subscription_id", subscription.id);
          if (updateError) throw updateError;
          sent++;
        } catch (error) {
          const statusCode = Number((error as { statusCode?: number })?.statusCode ?? 0);
          if (statusCode === 404 || statusCode === 410) {
            await supabase.from("web_push_subscriptions").delete().eq("id", subscription.id);
          } else {
            const message = error instanceof Error ? error.message : "Push delivery failed";
            await supabase
              .from("push_notification_deliveries")
              .update({ status: "failed", last_error: message.slice(0, 500), updated_at: new Date().toISOString() })
              .eq("plan_id", plan.id)
              .eq("subscription_id", subscription.id);
          }
          console.error("Web Push delivery failed", statusCode || "unknown");
          failed++;
        }
      }
    }

    return Response.json({ ok: true, dryRun, candidates, sent, failed, skipped });
  } catch (error) {
    console.error("Push dispatch failed", error);
    return Response.json({ error: "Push dispatch failed." }, { status: 500 });
  }
});
