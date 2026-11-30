import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Link2, Upload, Unplug, UserRound, Brain, Palette, ShieldCheck, LogOut, Save, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";
import { GlobalBackgroundSettings, applySavedGlobalBackground } from "@/components/app/GlobalBackgroundSettings";

type TikTokStatus = { connected: boolean; displayName?: string | null; avatarUrl?: string | null; scopes?: string[]; mode?: "production" | "sandbox"; configuration?: { productionConfigured: boolean; sandboxConfigured: boolean } };
type Preferences = { language: "my" | "en"; game: string; tone: "funny" | "competitive" | "professional" | "friendly"; theme: "dark" | "light"; accent: "lime" | "cyan" | "violet"; density: "comfortable" | "compact"; motion: boolean; reminders: boolean; usageAlerts: boolean };
const KEY = "bgc.creator.preferences.v1";
const defaults: Preferences = { language: "my", game: "", tone: "competitive", theme: "dark", accent: "lime", density: "comfortable", motion: true, reminders: false, usageAlerts: true };
const readPreferences = (): Preferences => {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return defaults; }
};
const applyAppearance = (p: Preferences) => {
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.classList.toggle("dark", p.theme === "dark");
  root.dataset.accent = p.accent;
  root.dataset.density = p.density;
  root.dataset.motion = p.motion ? "on" : "off";
  root.style.colorScheme = p.theme;
};

export const Route = createFileRoute("/settings")({
  head: () => seo("ဆက်တင်", "Website language, creator profile, AI preferences, appearance, account data, and connections."),
  component: Page,
});

function Page() {
  const [prefs, setPrefs] = useState<Preferences>(defaults);
  const [profile, setProfile] = useState({ displayName: "", email: "" });
  const [profileBusy, setProfileBusy] = useState(false);
  const [tiktokStatus, setTiktokStatus] = useState<{ productionConfigured: boolean; sandboxConfigured: boolean } | null>(null);
  const [account, setAccount] = useState<TikTokStatus | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const activeController = useRef<AbortController | null>(null);
  const [activeTask, setActiveTask] = useState<string | null>(null);
  const beginTask = (name: string) => { activeController.current?.abort(); const controller = new AbortController(); activeController.current = controller; setActiveTask(name); return controller; };
  const finishTask = (controller: AbortController) => { if (activeController.current === controller) { activeController.current = null; setActiveTask(null); } };
  const cancelTask = () => { activeController.current?.abort(); activeController.current = null; setActiveTask(null); setProfileBusy(false); setUploading(false); };

  const refreshTikTok = async () => {
    try {
      const response = await fetch("/api/tiktok/status", { cache: "no-store" });
      if (response.ok) {
        const result = await response.json() as TikTokStatus;
        setTiktokStatus(result.configuration ?? null);
        setAccount(result);
      }
    } catch { setAccount({ connected: false }); }
  };

  useEffect(() => {
    const initialPreferences = readPreferences();
    setPrefs(initialPreferences);
    applyAppearance(initialPreferences);
    void applySavedGlobalBackground();
    const load = async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (user) {
        setSignedIn(true);
        setProfile({ displayName: "", email: user.email ?? "" });
        const { data: row } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
        setProfile({ displayName: row?.display_name ?? String(user.user_metadata?.display_name ?? ""), email: user.email ?? "" });
      }
    };
    void load();
    void refreshTikTok();
    return () => { activeController.current?.abort(); };
  }, []);

  const savePreferences = (next: Preferences) => {
    setPrefs(next);
    const existing = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } })();
    localStorage.setItem(KEY, JSON.stringify({ ...existing, ...next }));
    applyAppearance(next);
    void applySavedGlobalBackground();
    window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next }));
    window.dispatchEvent(new Event("bgc-language-change"));
    toast.success(next.language === "en" ? "Settings saved." : "ဆက်တင်များ သိမ်းပြီးပါပြီ");
  };
  const updatePref = <K extends keyof Preferences>(key: K, value: Preferences[K]) => savePreferences({ ...prefs, [key]: value });
  const updateAppearanceDraft = (patch: Partial<Preferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    applyAppearance(next);
  };

  const saveProfile = async () => {
    const controller = beginTask("profile");
    setProfileBusy(true);
    const { data } = await supabase.auth.getUser();
    if (!data.user) { finishTask(controller); setProfileBusy(false); toast.error("Profile သိမ်းရန် အကောင့်ဝင်ပါ"); return; }
    const { error } = await supabase.from("profiles").upsert({
      id: data.user.id,
      display_name: profile.displayName.trim() || null,
    }).abortSignal(controller.signal);
    finishTask(controller);
    setProfileBusy(false);
    if (controller.signal.aborted) return;
    if (error) toast.error("Profile သိမ်း၍ မရပါ။ ပြန်ကြိုးစားပါ။");
    else toast.success("Creator Profile သိမ်းပြီးပါပြီ");
  };

  const uploadVideo = async () => {
    if (!video) { toast.error("TikTok သို့ပို့မည့် Video ဖိုင် ရွေးပါ"); return; }
    const controller = beginTask("upload");
    setUploading(true);
    try {
      const body = new FormData(); body.set("video", video);
      const response = await fetch("/api/tiktok/upload", { method: "POST", body, signal: controller.signal });
      const result = await response.json() as { success?: boolean; message?: string; error?: string };
      if (!response.ok || !result.success) throw new Error(result.error ?? "Upload မအောင်မြင်ပါ");
      toast.success(result.message ?? "TikTok Inbox သို့ ပို့ပြီးပါပြီ"); setVideo(null);
    } catch (error) { if (!(error instanceof Error && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "Upload မအောင်မြင်ပါ"); }
    finally { finishTask(controller); setUploading(false); }
  };

  const disconnect = async () => {
    const controller = beginTask("disconnect");
    try {
      const response = await fetch("/api/tiktok/status", { method: "DELETE", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.ok) { setAccount({ connected: false }); toast.success("TikTok အကောင့် ချိတ်ဆက်မှု ဖြုတ်ပြီးပါပြီ"); }
      else toast.error("ချိတ်ဆက်မှု ဖြုတ်၍ မရပါ");
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) toast.error("ချိတ်ဆက်မှု ဖြုတ်၍ မရပါ");
    } finally { finishTask(controller); }
  };

  const signOut = async () => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await subscription.unsubscribe();
        if (authData.user) {
          const { error: subscriptionError } = await supabase.from("web_push_subscriptions").delete()
            .eq("user_id", authData.user.id).eq("endpoint", subscription.endpoint);
          if (subscriptionError) console.warn("Could not remove this device's push subscription:", subscriptionError.message);
        }
      }
    } catch (pushError) {
      console.warn("Could not unsubscribe this device from Web Push:", pushError);
    }
    const { error } = await supabase.auth.signOut();
    if (error) toast.error("အကောင့်မှ ထွက်၍ မရပါ");
    else { setSignedIn(false); toast.success("အကောင့်မှ ထွက်ပြီးပါပြီ"); window.location.assign("/auth"); }
  };

  const en = prefs.language === "en";
  return (
    <div className="space-y-5">
      <PageHeader title="Creator Control Center" desc="Creator Profile၊ AI အပြုအမူ၊ Website ပုံစံ၊ အသိပေးချက်နှင့် သင့်ဒေတာများကို တစ်နေရာတည်းမှ စီမံပါ။" />
      {activeTask && <button type="button" className="btn btn-ghost" onClick={cancelTask}>လုပ်ဆောင်မှု ရပ်တန့်ရန်</button>}

      {signedIn && <section className="panel flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><UserRound className="h-5 w-5 text-primary"/><h2 className="font-semibold">{en ? "Account" : "အကောင့်"}</h2></div>
          <p className="mt-1 truncate text-sm text-muted-foreground">{profile.email}</p>
        </div>
        <button type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-secondary/50 px-5 py-2.5 text-sm font-semibold transition hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" onClick={signOut}>
          <LogOut className="h-4 w-4"/>{en ? "Sign out" : "အကောင့်မှ ထွက်ရန်"}
        </button>
      </section>}

      <section className="panel space-y-3">
        <div className="flex items-center gap-2"><Link2 className="h-5 w-5 text-primary"/><h2 className="font-semibold">{en ? "TikTok Integration" : "TikTok ချိတ်ဆက်မှု"}</h2></div>
        <div className="rounded-lg border border-border bg-secondary/40 p-3 text-sm">
          <h3 className="font-semibold">{en ? "TikTok Account" : "TikTok အကောင့်"}</h3>
          {account?.connected ? <div className="mt-3 space-y-3">
            <div className="flex items-center gap-3">{account.avatarUrl && <img src={account.avatarUrl} alt="" className="h-10 w-10 rounded-full"/>}<div><p className="font-medium">{account.displayName || (en ? "TikTok account connected" : "TikTok အကောင့် ချိတ်ဆက်ပြီး")}</p><p className="text-xs text-muted-foreground">Login Kit · {account.mode==="sandbox"?"Sandbox":"Production"}</p></div></div>
            <p className="text-xs text-muted-foreground">{en ? "Permissions:" : "ခွင့်ပြုချက်များ:"} {(account.scopes??[]).join(", ")||"မသိရှိပါ"}</p>
            <label className="block text-sm">{en ? "Video to send as a draft (MP4, MOV, WEBM · up to 50 MB)" : "Draft ပို့မည့် Video (MP4, MOV, WEBM · 50 MB အောက်)"}<input className="field mt-1" type="file" accept="video/mp4,video/quicktime,video/webm" onChange={e=>setVideo(e.target.files?.[0]??null)}/></label>
            {video && <p className="text-xs text-muted-foreground">{video.name} · {(video.size/(1024*1024)).toFixed(1)} MB</p>}
            <button type="button" className="btn btn-primary settings-action-btn" onClick={uploadVideo} disabled={uploading||!video}>{uploading?<Loader2 className="h-4 w-4 animate-spin"/>:<Upload className="h-4 w-4"/>} {en ? "Send to TikTok Drafts" : "TikTok Draft သို့ ပို့ရန်"}</button>
            <p className="text-xs text-muted-foreground">{en ? "Review the draft in your TikTok Inbox before publishing." : "Draft ကို TikTok Inbox မှာ ကိုယ်တိုင်စစ်ဆေးပြီး Post တင်ရပါမယ်။"}</p>
            <button type="button" className="btn btn-ghost settings-action-btn" onClick={disconnect}><Unplug className="h-4 w-4"/> {en ? "Disconnect" : "ချိတ်ဆက်မှု ဖြုတ်ရန်"}</button>
          </div> : <div className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">{en ? "Use Sandbox for testing. Use Production only after TikTok App Review approval." : "Sandbox ကို စမ်းသပ်ရန် အသုံးပြုပါ။ Production ကို TikTok App Review အတည်ပြုပြီးမှ သုံးပါ။"}</p>
            <div className="flex flex-wrap gap-2">
              <a className="btn btn-primary inline-flex" href="/api/tiktok/oauth?mode=sandbox" aria-disabled={!tiktokStatus?.sandboxConfigured} onClick={e=>{if(!tiktokStatus?.sandboxConfigured)e.preventDefault();}}><Link2 className="h-4 w-4"/> {en ? "Connect Sandbox" : "Sandbox ချိတ်ရန်"}</a>
              <a className="btn btn-ghost inline-flex" href="/api/tiktok/oauth?mode=production" aria-disabled={!tiktokStatus?.productionConfigured} onClick={e=>{if(!tiktokStatus?.productionConfigured)e.preventDefault();}}>{en ? "Connect Production" : "Production ချိတ်ရန်"}</a>
            </div>
            {!tiktokStatus?.sandboxConfigured && <p className="text-xs text-amber-600">{en ? "Sandbox credentials are not configured." : "Sandbox Credentials မသတ်မှတ်ရသေးပါ။"}</p>}
          </div>}
          <div className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
            <p>{en ? "Production credentials:" : "Production Credentials:"} {tiktokStatus ? (tiktokStatus.productionConfigured ? (en ? "Configured" : "ပြည့်စုံ") : (en ? "Not configured" : "မပြည့်စုံ")) : (en ? "Checking..." : "စစ်ဆေးနေသည်...")}</p>
            <p>{en ? "Sandbox credentials:" : "Sandbox Credentials:"} {tiktokStatus ? (tiktokStatus.sandboxConfigured ? (en ? "Configured" : "ပြည့်စုံ") : (en ? "Not configured" : "မပြည့်စုံ")) : (en ? "Checking..." : "စစ်ဆေးနေသည်...")}</p>
            <p className="mt-2">{en ? "Client Secrets and Access Tokens are never sent to the browser." : "Client Secret နှင့် Access Token များကို Browser ထဲသို့ မပို့ပါ။"}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
