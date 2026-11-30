import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bell, BellRing, CalendarDays, CheckCircle2, Clock3, Trash2 } from "lucide-react";
import { DemoNotice, PageHeader, seo } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/planner")({
  head: () => seo("နေ့စဉ် တင်ရန် အစီအစဉ်", "Gaming content များကို နေ့စွဲနှင့် အချိန်အလိုက် စီစဉ်ပါ"),
  component: Page,
});

type PostStatus = "planned" | "ready" | "posted" | "skipped";
type Post = {
  id: string;
  planned_date: string;
  planned_time: string;
  title: string;
  status: PostStatus;
  platform: "both" | "tiktok" | "facebook";
  details: string;
  reminder_minutes: number;
};
const VAPID_PUBLIC_KEY = "BEFYeEzxdn--uMlT-g2m_fbgt-IilRvb-K3dEzvS96wruOIlRuEyc6TtSkN8yidz5qt-Tav09hSsvLG-ah-LGeU";
function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}
const STORAGE_KEY = "planner";
const dayNames = ["တနင်္ဂနွေ", "တနင်္လာ", "အင်္ဂါ", "ဗုဒ္ဓဟူး", "ကြာသပတေး", "သောကြာ", "စနေ"];
const dayNamesEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const statusLabels: Record<PostStatus, string> = {
  planned: "စီစဉ်ထားသည်", ready: "တင်ရန်အသင့်", posted: "တင်ပြီး", skipped: "မတင်ဖြစ်",
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const makeId = () => crypto.randomUUID();
const isPostStatus = (value: unknown): value is PostStatus =>
  value === "planned" || value === "ready" || value === "posted" || value === "skipped";

function normalizePost(raw: Record<string, unknown>): Post {
  let date = typeof raw.planned_date === "string" ? raw.planned_date : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const legacyDays = ["တနင်္ဂနွေ", "တနင်္လာ", "အင်္ဂါ", "ဗုဒ္ဓဟူး", "ကြာသပတေး", "သောကြာ", "စနေ"];
    const target = legacyDays.indexOf(String(raw.day ?? ""));
    const d = new Date();
    if (target >= 0) d.setDate(d.getDate() + ((target - d.getDay() + 7) % 7));
    date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const oldId = raw.id;
  const id = typeof oldId === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(oldId) ? oldId : makeId();
  return {
    id, planned_date: date,
    planned_time: typeof raw.planned_time === "string" ? raw.planned_time : typeof raw.time === "string" ? raw.time : "19:00",
    title: String(raw.title ?? "Untitled content"),
    status: isPostStatus(raw.status) ? raw.status : raw.done ? "posted" : "planned",
    platform: raw.platform === "tiktok" || raw.platform === "facebook" ? raw.platform : "both",
    details: typeof raw.details === "string" ? raw.details : "",
    reminder_minutes: [0, 10, 30, 60].includes(Number(raw.reminder_minutes)) ? Number(raw.reminder_minutes) : 0,
  };
}
function toRow(post: Post, userId: string) {
  return {
    id: post.id, user_id: userId, planned_date: post.planned_date,
    planned_time: post.planned_time, content_title: post.title,
    status: post.status, platform: post.platform, details: post.details,
    reminder_minutes: post.reminder_minutes,
  };
}

function Page() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [userId, setUserId] = useState<string | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudWarning, setCloudWarning] = useState(false);
  const [noticePermission, setNoticePermission] = useState("default");
  const [pushReady, setPushReady] = useState(false);
  const [form, setForm] = useState({
    planned_date: today(), planned_time: "19:00", title: "",
    platform: "both" as Post["platform"], details: "", reminder_minutes: 0,
  });
  const notified = useRef(new Set<string>());
  const cloudController = useRef<AbortController | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const beginCloud = () => { cloudController.current?.abort(); const controller = new AbortController(); cloudController.current = controller; setCloudBusy(true); return controller; };
  const finishCloud = (controller: AbortController) => { if (cloudController.current === controller) { cloudController.current = null; setCloudBusy(false); } };
  const cancelCloud = () => { cloudController.current?.abort(); cloudController.current = null; setCloudBusy(false); };
  const en = language === "en";

  useEffect(() => {
    const syncLanguage = () => setLanguage(getCreatorPreferences().language);
    syncLanguage();
    window.addEventListener("bgc-language-change", syncLanguage);
    window.addEventListener("bgc:preferences-updated", syncLanguage);
    return () => {
      window.removeEventListener("bgc-language-change", syncLanguage);
      window.removeEventListener("bgc:preferences-updated", syncLanguage);
    };
  }, []);

  useEffect(() => {
    setLanguage(getCreatorPreferences().language);
    if ("Notification" in window) setNoticePermission(Notification.permission);
    let local: Post[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as Record<string, unknown>[];
      local = Array.isArray(raw) ? raw.map(normalizePost) : [];
    } catch { local = []; }
    setPosts(local);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(local));

    let alive = true;
    const loadController = new AbortController();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!alive || !data.user) { setCloudReady(true); return; }
      setUserId(data.user.id);
      if ("serviceWorker" in navigator && "PushManager" in window) {
        const registration = await navigator.serviceWorker.getRegistration();
        const currentSubscription = await registration?.pushManager.getSubscription();
        if (currentSubscription) {
          const { data: pushRows } = await supabase.from("web_push_subscriptions")
            .select("id").eq("user_id", data.user.id).eq("endpoint", currentSubscription.endpoint).limit(1).abortSignal(loadController.signal);
          if (alive && pushRows?.length) setPushReady(true);
        }
      }
      const { data: rows, error } = await supabase.from("posting_plans").select("*").order("planned_date").order("planned_time").abortSignal(loadController.signal);
      if (!alive) return;
      if (error) { setCloudWarning(true); setCloudReady(true); return; }
      const remote = (rows ?? []).map((row) => normalizePost({
        id: row.id, planned_date: row.planned_date, planned_time: row.planned_time,
        title: row.content_title, status: row.status, platform: row.platform,
        details: row.details, reminder_minutes: row.reminder_minutes,
      }));
      const remoteIds = new Set(remote.map((p) => p.id));
      const localOnly = local.filter((p) => !remoteIds.has(p.id));
      if (localOnly.length) {
        const { error: syncError } = await supabase.from("posting_plans").upsert(localOnly.map((p) => toRow(p, data.user!.id))).abortSignal(loadController.signal);
        if (syncError) setCloudWarning(true);
      }
      setPosts([...remote, ...localOnly].sort((a, b) => (a.planned_date + a.planned_time).localeCompare(b.planned_date + b.planned_time)));
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...remote, ...localOnly]));
      setCloudReady(true);
    }).catch(() => { if (alive) { setCloudWarning(true); setCloudReady(true); } });
    return () => { alive = false; loadController.abort(); };
  }, []);

  const persist = useCallback((next: Post[]) => {
    setPosts(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const add = async () => {
    if (!form.title.trim()) { toast.error(en ? "Enter a video title." : "ဗီဒီယို ခေါင်းစဉ် ရေးပါ။"); return; }
    const post: Post = { ...form, id: makeId(), title: form.title.trim(), status: "planned" };
    const next = [...posts, post].sort((a, b) => (a.planned_date + a.planned_time).localeCompare(b.planned_date + b.planned_time));
    persist(next);
    setForm((v) => ({ ...v, title: "", details: "" }));
    if (userId) {
      const controller = beginCloud();
      try {
        const { error } = await supabase.from("posting_plans").insert(toRow(post, userId)).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) { setCloudWarning(true); toast.warning(en ? "Saved on this device; cloud sync needs setup." : "ဒီဖုန်းမှာ သိမ်းပြီးပါပြီ။ Cloud Sync ကို စစ်ဆေးရန်လိုပါသည်။"); return; }
      } finally { finishCloud(controller); }
    }
    toast.success(en ? "Plan added." : "အစီအစဉ် ထည့်ပြီးပါပြီ။");
  };

  const updateStatus = async (post: Post, status: PostStatus) => {
    const next = posts.map((p) => p.id === post.id ? { ...p, status } : p);
    persist(next);
    if (userId) {
      const controller = beginCloud();
      try {
        const { error } = await supabase.from("posting_plans").update({ status }).eq("id", post.id).abortSignal(controller.signal);
        if (!controller.signal.aborted && error) setCloudWarning(true);
      } finally { finishCloud(controller); }
    }
  };

  const remove = async (post: Post) => {
    persist(posts.filter((p) => p.id !== post.id));
    if (userId) {
      const controller = beginCloud();
      try {
        const { error } = await supabase.from("posting_plans").delete().eq("id", post.id).abortSignal(controller.signal);
        if (!controller.signal.aborted && error) setCloudWarning(true);
      } finally { finishCloud(controller); }
    }
  };

  const enableNotifications = async () => {
    if (!("Notification" in window)) { toast.error(en ? "Notifications are not supported in this browser." : "ဒီ Browser မှာ Notification မရနိုင်ပါ။"); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      toast.error(en ? "Background push is not supported here. Try installing the app on a supported browser." : "ဒီ Browser မှာ Background Push မရနိုင်ပါ။ Push Support ရှိသော Browser ဖြင့် စမ်းပါ။");
      return;
    }
    const permission = await Notification.requestPermission();
    setNoticePermission(permission);
    if (permission !== "granted") {
      toast.error(en ? "Allow notifications in your browser settings to continue." : "ဆက်လုပ်ရန် Browser Settings မှ Notification ခွင့်ပြုပေးပါ။");
      return;
    }
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        toast.error(en ? "Sign in to save background reminders to your account." : "App ပိတ်ထားချိန် Reminder ရရှိရန် အကောင့်ဝင်ထားပါ။");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
        });
      }
      const serialized = subscription.toJSON();
      if (!serialized.keys?.p256dh || !serialized.keys.auth) throw new Error("Push subscription keys are unavailable.");
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const controller = beginCloud();
      const { error: saveError } = await supabase.from("web_push_subscriptions").upsert({
        user_id: authData.user.id,
        endpoint: subscription.endpoint,
        p256dh: serialized.keys.p256dh,
        auth: serialized.keys.auth,
        timezone,
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" }).abortSignal(controller.signal);
      finishCloud(controller);
      if (controller.signal.aborted) return;
      if (saveError) throw saveError;
      setPushReady(true);
      toast.success(en ? "Background reminders are enabled on this device." : "ဒီ Device မှာ App ပိတ်ထားချိန် Reminder ရရှိရန် ဖွင့်ပြီးပါပြီ။");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      console.error("Web Push subscription setup failed:", error);
      toast.error(en ? "Could not enable background reminders. Please try again." : "Background Reminder ဖွင့်မရပါ။ ပြန်လည်စမ်းကြည့်ပါ။");
    }
  };

  const disableNotifications = async () => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await subscription.unsubscribe();
        if (authData.user) {
          const controller = beginCloud();
          const { error } = await supabase.from("web_push_subscriptions").delete()
            .eq("user_id", authData.user.id).eq("endpoint", subscription.endpoint).abortSignal(controller.signal);
          finishCloud(controller);
          if (controller.signal.aborted) return;
          if (error) throw error;
        }
      }
      setPushReady(false);
      toast.success(en ? "Background reminders disabled on this device." : "ဒီ Device မှာ Background Reminder ပိတ်ပြီးပါပြီ။");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      console.error("Web Push unsubscribe failed:", error);
      toast.error(en ? "Could not disable background reminders." : "Background Reminder ပိတ်မရပါ။");
    }
  };

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const check = async () => {
      if (pushReady) return;
      const now = Date.now();
      posts.forEach((post) => {
        if (!post.reminder_minutes || post.status === "posted" || post.status === "skipped" || notified.current.has(post.id)) return;
        const due = new Date(`${post.planned_date}T${post.planned_time}:00`).getTime() - post.reminder_minutes * 60_000;
        if (due <= now && due > now - 60_000) {
          notified.current.add(post.id);
          const options = { body: `${post.title} — ${post.planned_time}` };
          const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
          if ("serviceWorker" in navigator) {
            void navigator.serviceWorker.getRegistration().then(async (registration) => {
              if (registration) {
                await registration.showNotification("Content Planner", options);
              } else if (!isMobile) {
                new Notification("Content Planner", options);
              }
            }).catch(() => undefined);
          } else if (!isMobile) {
            try { new Notification("Content Planner", options); } catch { /* Mobile browsers require service-worker notifications. */ }
          }
        }
      });
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 15_000);
    return () => window.clearInterval(timer);
  }, [posts, pushReady]);

  const sorted = [...posts].sort((a, b) => (a.planned_date + a.planned_time).localeCompare(b.planned_date + b.planned_time));
  const count = (status: PostStatus) => posts.filter((p) => p.status === status).length;
  const dateLabel = (date: string) => {
    const d = new Date(`${date}T12:00:00`);
    return `${date} · ${(en ? dayNamesEn : dayNames)[d.getDay()]}`;
  };

  return (
    <div className="space-y-5">
      <PageHeader title={en ? "Posting Planner" : "နေ့စဉ် တင်ရန် အစီအစဉ်"} desc={en ? "Plan videos and receive scheduled reminders, even when the app is closed (with push enabled)." : "ဗီဒီယိုတင်မည့်အချိန် စီစဉ်ပြီး Push ဖွင့်ထားပါက App ပိတ်ထားချိန်မှာပါ Reminder ရယူပါ။"} />
      <DemoNotice>{en ? "Sign in and enable background reminders on each device. Push delivery depends on browser and device notification settings; posts are never published automatically." : "Device တစ်ခုချင်းစီမှာ အကောင့်ဝင်ပြီး Background Reminder ကို ဖွင့်ပါ။ Browser နှင့် Device Notification Settings ပေါ်မူတည်ပြီး Push ရရှိပါမည်။ Post ကို အလိုအလျောက် မတင်ပါ။"}</DemoNotice>
      {cloudBusy && <button type="button" className="btn btn-ghost" onClick={cancelCloud}>{en ? "Cancel cloud sync" : "Cloud Sync ရပ်တန့်ရန်"}</button>}
      {cloudWarning && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{en ? "Cloud sync is not ready. Your plans remain saved on this device. Apply the latest Supabase migration and try again." : "Cloud Sync မပြည့်စုံသေးပါ။ အစီအစဉ်များကို ဒီဖုန်းမှာ သိမ်းထားပါတယ်။ Supabase Migration ကို Apply လုပ်ပြီး ပြန်စစ်ပါ။"}</p>}
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{en ? "New posting plan" : "အစီအစဉ်အသစ် ထည့်ရန်"}</h2>
          <button type="button" className="btn btn-ghost text-xs" onClick={() => void (pushReady ? disableNotifications() : enableNotifications())}>{pushReady ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}{pushReady ? (en ? "Disable background reminders" : "Background Reminder ပိတ်ရန်") : (noticePermission === "granted" ? (en ? "Finish push setup" : "Push Setup ပြီးအောင်လုပ်ရန်") : (en ? "Enable reminders" : "Reminder ခွင့်ပြုရန်"))}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm">{en ? "Post date" : "တင်မည့်နေ့စွဲ"}<input type="date" className="field" min={today()} value={form.planned_date} onChange={(e) => setForm({ ...form, planned_date: e.target.value })} /></label>
          <label className="space-y-1 text-sm">{en ? "Post time" : "တင်မည့်အချိန်"}<input type="time" className="field" value={form.planned_time} onChange={(e) => setForm({ ...form, planned_time: e.target.value })} /></label>
          <label className="space-y-1 text-sm sm:col-span-2">{en ? "Video title" : "ဗီဒီယို ခေါင်းစဉ်"}<input className="field" maxLength={160} placeholder={en ? "Video title" : "ဗီဒီယို ခေါင်းစဉ်"} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="space-y-1 text-sm">{en ? "Platform" : "Platform"}<select className="field" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value as Post["platform"] })}><option value="both">TikTok + Facebook Reels</option><option value="tiktok">TikTok</option><option value="facebook">Facebook Reels</option></select></label>
          <label className="space-y-1 text-sm">{en ? "Reminder" : "ကြိုတင်သတိပေးရန်"}<select className="field" value={form.reminder_minutes} onChange={(e) => setForm({ ...form, reminder_minutes: Number(e.target.value) })}><option value={0}>{en ? "No reminder" : "မလိုပါ"}</option><option value={10}>10 {en ? "minutes" : "မိနစ်"}</option><option value={30}>30 {en ? "minutes" : "မိနစ်"}</option><option value={60}>1 {en ? "hour" : "နာရီ"}</option></select></label>
          <label className="space-y-1 text-sm sm:col-span-2">{en ? "Notes / caption / hashtags (optional)" : "မှတ်စု / Caption / Hashtag (မဖြည့်လည်းရ)"}<textarea className="field min-h-10" rows={2} maxLength={2000} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} /></label>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => void add()}>{en ? "Add to planner" : "အစီအစဉ်ထဲ ထည့်ရန်"}</button>
      </section>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["planned", "ready", "posted", "skipped"] as PostStatus[]).map((status) => <div className="panel" key={status}><p className="text-xs text-muted-foreground">{en ? ({ planned: "Planned", ready: "Ready", posted: "Posted", skipped: "Skipped" } as Record<PostStatus, string>)[status] : statusLabels[status]}</p><p className="mt-1 text-2xl font-bold tabular-nums">{count(status)}</p></div>)}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="h-4 w-4" />{en ? "Your schedule" : "တင်ရန် အစီအစဉ်များ"}</h2><span className="text-xs text-muted-foreground">{cloudReady ? (userId ? (en ? "Account sync" : "Account Sync") : (en ? "This device" : "ဒီဖုန်းတွင်သာ")) : (en ? "Loading…" : "ဖွင့်နေသည်…")}</span></div>
        {sorted.length === 0 ? <div className="panel py-8 text-center text-sm text-muted-foreground">{en ? "No plans yet. Add your first video above." : "အစီအစဉ် မရှိသေးပါ။ အပေါ်မှာ ပထမဆုံးဗီဒီယိုကို ထည့်ပါ။"}</div> : sorted.map((post) => (
          <article key={post.id} className="panel flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-primary">{dateLabel(post.planned_date)} · {post.planned_time}</p>
              <h3 className={`mt-1 font-semibold ${post.status === "posted" ? "text-muted-foreground line-through" : ""}`}>{post.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{post.platform === "both" ? "TikTok + Facebook Reels" : post.platform === "tiktok" ? "TikTok" : "Facebook Reels"}{post.reminder_minutes ? (en ? ` · ${post.reminder_minutes} min reminder` : ` · ${post.reminder_minutes} မိနစ် ကြိုသတိပေး`) : ""}</p>
              {post.details && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{post.details}</p>}
            </div>
            <div className="flex items-center gap-2">
              <select className="field h-9 min-w-32 text-xs" aria-label={en ? "Post status" : "Post အခြေအနေ"} value={post.status} onChange={(e) => void updateStatus(post, e.target.value as PostStatus)}>
                <option value="planned">{en ? "Planned" : "စီစဉ်ထား"}</option><option value="ready">{en ? "Ready" : "တင်ရန်အသင့်"}</option><option value="posted">{en ? "Posted" : "တင်ပြီး"}</option><option value="skipped">{en ? "Skipped" : "မတင်ဖြစ်"}</option>
              </select>
              {post.reminder_minutes > 0 && <BellRing className="h-4 w-4 text-muted-foreground" />}
              <button type="button" className="btn btn-ghost h-9 px-2" aria-label={en ? "Delete plan" : "အစီအစဉ်ဖျက်ရန်"} onClick={() => void remove(post)}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
            </div>
          </article>
        ))}
      </section>
      <p className="text-xs text-muted-foreground"><Clock3 className="mr-1 inline h-3 w-3" />{en ? "Browser reminders only trigger while this page is open. For reliable background reminders, a push notification service is needed." : "Browser Reminder များသည် ဒီစာမျက်နှာဖွင့်ထားချိန်တွင်သာ အသိပေးနိုင်ပါသည်။ App ပိတ်ထားချိန်တွင် သတိပေးရန် Push Notification Service ထပ်မံလိုအပ်ပါသည်။"}</p>
    </div>
  );
}
