import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link2, Upload, Unplug, UserRound, Brain, Palette, ShieldCheck, LogOut, Save, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, NeonLoading } from "@/components/app/ui";
import { seo } from "@/components/app/ui-helpers";
import { GlobalBackgroundSettings } from "@/components/app/GlobalBackgroundSettings";
import { applySavedGlobalBackground } from "@/components/app/global-background";

type TikTokStatus = { connected: boolean; displayName?: string | null; avatarUrl?: string | null; scopes?: string[]; mode?: "production" | "sandbox"; configuration?: { productionConfigured: boolean; sandboxConfigured: boolean } };
type Preferences = { language: "my" | "en"; game: string; tone: "funny" | "competitive" | "professional" | "friendly"; theme: "dark" | "light"; accent: "lime" | "cyan" | "violet"; density: "comfortable" | "compact"; motion: boolean; reminders: boolean; usageAlerts: boolean };
const KEY = "bgc.creator.preferences.v1";
const defaults: Preferences = { language: "my", game: "", tone: "competitive", theme: "dark", accent: "lime", density: "comfortable", motion: true, reminders: false, usageAlerts: true };
const readPreferences = (): Preferences => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Preferences>;
    const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(v as T) ? v as T : fallback;
    return {
      language: pick(raw.language, ["my","en"] as const, defaults.language),
      game: typeof raw.game === "string" ? raw.game : defaults.game,
      tone: pick(raw.tone, ["funny","competitive","professional","friendly"] as const, defaults.tone),
      theme: pick(raw.theme, ["dark","light"] as const, defaults.theme),
      accent: pick(raw.accent, ["lime","cyan","violet"] as const, defaults.accent),
      density: pick(raw.density, ["comfortable","compact"] as const, defaults.density),
      motion: typeof raw.motion === "boolean" ? raw.motion : defaults.motion,
      reminders: typeof raw.reminders === "boolean" ? raw.reminders : defaults.reminders,
      usageAlerts: typeof raw.usageAlerts === "boolean" ? raw.usageAlerts : defaults.usageAlerts,
    };
  } catch { return defaults; }
};
const writePreferences = (next: Preferences): boolean => {
  try {
    const existing = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } })();
    localStorage.setItem(KEY, JSON.stringify({ ...existing, ...next }));
    return true;
  } catch { return false; }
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
  const [authChecked, setAuthChecked] = useState(false);
  const [tiktokChecked, setTiktokChecked] = useState(false);
  const [gameDraft, setGameDraft] = useState<string | null>(null);
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  const [tiktokError, setTiktokError] = useState(false);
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
        setTiktokError(false);
      } else setTiktokError(true);
    } catch { setTiktokError(true); }
    finally { setTiktokChecked(true); }
  };

  useEffect(() => {
    const initialPreferences = readPreferences();
    setPrefs(initialPreferences);
    applyAppearance(initialPreferences);
    void applySavedGlobalBackground();
    const load = async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error) throw error;
        const user = data.user;
        if (user) {
          setSignedIn(true);
          setProfile({ displayName: "", email: user.email ?? "" });
          const { data: row, error: rowError } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
          if (rowError) { setProfileLoadFailed(true); }
          else setProfile({ displayName: row?.display_name ?? String(user.user_metadata?.display_name ?? ""), email: user.email ?? "" });
        }
      } catch { setProfileLoadFailed(true); }
      finally { setAuthChecked(true); }
    };
    void load();
    void refreshTikTok();
    return () => { activeController.current?.abort(); };
  }, []);

  const savePreferences = (next: Preferences) => {
    setPrefs(next);
    const ok = writePreferences(next);
    applyAppearance(next);
    void applySavedGlobalBackground();
    window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next }));
    window.dispatchEvent(new Event("bgc-language-change"));
    if (ok) toast.success(next.language === "en" ? "Settings saved." : "ဆက်တင်များ သိမ်းပြီးပါပြီ");
    else toast.error(next.language === "en" ? "Could not save settings on this device." : "ဆက်တင် သိမ်း၍ မရပါ။");
  };
  const updatePref = <K extends keyof Preferences>(key: K, value: Preferences[K]) => savePreferences({ ...prefs, [key]: value });
  const saveGame = () => { if (gameDraft !== null && gameDraft !== prefs.game) { const next = { ...prefs, game: gameDraft }; setPrefs(next); writePreferences(next); window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next })); } setGameDraft(null); };
  const updateAppearanceDraft = (patch: Partial<Preferences>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    writePreferences(next);
    applyAppearance(next);
    void applySavedGlobalBackground();
    window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next }));
  };

  const saveProfile = async () => {
    const controller = beginTask("profile");
    setProfileBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { toast.error(en ? "Sign in to save your profile." : "Profile သိမ်းရန် အကောင့်ဝင်ပါ"); return; }
      const { error } = await supabase.from("profiles").upsert({
        id: data.user.id,
        display_name: profile.displayName.trim() || null,
      }).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) toast.error(en ? "Could not save your profile. Please try again." : "Profile သိမ်း၍ မရပါ။ ပြန်ကြိုးစားပါ။");
      else toast.success(en ? "Creator profile saved." : "Creator Profile သိမ်းပြီးပါပြီ");
    } catch { if (!controller.signal.aborted) toast.error(en ? "Could not save your profile. Please try again." : "Profile သိမ်း၍ မရပါ။ ပြန်ကြိုးစားပါ။"); }
    finally { finishTask(controller); setProfileBusy(false); }
  };

  const uploadVideo = async () => {
    if (!video) { toast.error(en ? "Choose a video file to send to TikTok." : "TikTok သို့ပို့မည့် Video ဖိုင် ရွေးပါ"); return; }
    if (video.size > 50 * 1024 * 1024) { toast.error(en ? "Video must be under 50 MB." : "Video က 50 MB အောက် ဖြစ်ရပါမယ်။"); return; }
    if (!["video/mp4","video/quicktime","video/webm"].includes(video.type)) { toast.error(en ? "Only MP4, MOV or WEBM videos are supported." : "MP4, MOV, WEBM Video များသာ ရပါတယ်။"); return; }
    const controller = beginTask("upload");
    setUploading(true);
    try {
      const body = new FormData(); body.set("video", video);
      const response = await fetch("/api/tiktok/upload", { method: "POST", body, signal: controller.signal });
      const text = await response.text();
      let result: { success?: boolean; message?: string; error?: string } = {};
      try { result = JSON.parse(text) as typeof result; } catch { /* non-JSON error page */ }
      if (!response.ok || !result.success) throw new Error(result.error ?? (en ? "Upload failed." : "Upload မအောင်မြင်ပါ"));
      toast.success(result.message ?? (en ? "Sent to TikTok Inbox." : "TikTok Inbox သို့ ပို့ပြီးပါပြီ")); setVideo(null);
    } catch (error) { if (!(error instanceof Error && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : (en ? "Upload failed." : "Upload မအောင်မြင်ပါ")); }
    finally { finishTask(controller); setUploading(false); }
  };

  const disconnect = async () => {
    const controller = beginTask("disconnect");
    try {
      const response = await fetch("/api/tiktok/status", { method: "DELETE", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.ok) { setAccount({ connected: false }); toast.success(en ? "TikTok account disconnected." : "TikTok အကောင့် ချိတ်ဆက်မှု ဖြုတ်ပြီးပါပြီ"); }
      else toast.error(en ? "Could not disconnect." : "ချိတ်ဆက်မှု ဖြုတ်၍ မရပါ");
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) toast.error(en ? "Could not disconnect." : "ချိတ်ဆက်မှု ဖြုတ်၍ မရပါ");
    } finally { finishTask(controller); }
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) toast.error(en ? "Could not sign out." : "အကောင့်မှ ထွက်၍ မရပါ");
    else { setSignedIn(false); toast.success(en ? "Signed out." : "အကောင့်မှ ထွက်ပြီးပါပြီ"); window.location.assign("/auth"); }
  };

  const en = prefs.language === "en";
  return (
    <div className="space-y-5">
      <PageHeader title={en ? "Settings" : "ဆက်တင်"} desc={en ? "Manage your creator profile, AI behaviour, appearance and connections in one place." : "ဖန်တီးသူ ပရိုဖိုင်၊ AI အပြုအမူ၊ Website ပုံစံနှင့် ချိတ်ဆက်မှုများကို တစ်နေရာတည်းမှ စီမံပါ။"} />
      {activeTask && <button type="button" className="btn btn-ghost settings-action-btn" onClick={cancelTask}>{en ? "Cancel current task" : "လုပ်ဆောင်မှု ရပ်တန့်ရန်"}</button>}

      <section className="panel space-y-4">
        <div className="flex items-center gap-3"><span className="section-icon-chip"><UserRound className="h-5 w-5" /></span><h2 className="font-semibold">{en ? "Creator Profile" : "ဖန်တီးသူ ပရိုဖိုင်"}</h2></div>
        {!authChecked ? <NeonLoading compact label={en ? "Loading..." : "ဖွင့်နေသည်…"} /> : signedIn ? <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-secondary/30 p-4"><div className="min-w-0"><p className="text-xs text-muted-foreground">{en ? "Signed in as" : "အကောင့်"}</p><p className="truncate text-sm font-medium">{profile.email}</p></div><button type="button" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold transition active:scale-95 hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2" onClick={signOut}><LogOut className="h-4 w-4"/>{en ? "Sign out" : "အကောင့်မှ ထွက်ရန်"}</button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{en ? "Creator Name" : "ဖန်တီးသူ အမည်"}<input className="field mt-1" maxLength={80} value={profile.displayName} onChange={e=>setProfile({...profile,displayName:e.target.value})} placeholder={en ? "Your name" : "သင့်အမည်"} /></label>
          </div>
          <button type="button" className="btn btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60 sm:w-auto" onClick={saveProfile} disabled={profileBusy || profileLoadFailed}>{profileBusy ? <NeonLoading compact label={en ? "Saving..." : "သိမ်းနေသည်…"} /> : <Save className="h-4 w-4"/>} {en ? "Save" : "သိမ်းရန်"}</button>
        </> : <p className="text-sm text-muted-foreground">{en ? "Sign in to save your creator profile." : "Creator Profile သိမ်းရန် အကောင့်ဝင်ပါ။"} <a className="inline-flex min-h-11 items-center text-primary underline" href="/auth">{en ? "Sign in" : "အကောင့်ဝင်ရန်"}</a></p>}
      </section>

      <section className="panel space-y-4">
        <div className="flex items-center gap-3"><span className="section-icon-chip"><Brain className="h-5 w-5"/></span><h2 className="font-semibold">{en ? "Website & AI Preferences" : "Website နှင့် AI ဆက်တင်များ"}</h2></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">{en ? "Website Language" : "Website ဘာသာစကား"}<select className="field mt-1" value={prefs.language} onChange={e=>updatePref("language",e.target.value as Preferences["language"])}><option value="my">မြန်မာဘာသာ</option><option value="en">English</option></select></label>
          <label className="text-sm">{en ? "Primary Game" : "အဓိကကစားသည့် Game"}<input className="field mt-1" maxLength={80} value={gameDraft ?? prefs.game} onChange={e=>setGameDraft(e.target.value)} onBlur={saveGame} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}} placeholder={en ? "e.g. Mobile Legends" : "ဥပမာ - Mobile Legends"}/></label>
          <label className="text-sm">{en ? "Content Tone" : "Content လေသံ"}<select className="field mt-1" value={prefs.tone} onChange={e=>updatePref("tone",e.target.value as Preferences["tone"])}><option value="competitive">{en ? "Competitive" : "ယှဉ်ပြိုင်ဆန်သော"}</option><option value="funny">{en ? "Funny" : "ရယ်စရာ"}</option><option value="professional">{en ? "Professional" : "ပရော်ဖက်ရှင်နယ်"}</option><option value="friendly">{en ? "Friendly" : "ရင်းနှီးသော"}</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "This language applies across the website interface and is also used as the default response language for AI tools. Your game and tone preferences are reused where relevant." : "ဤဘာသာစကားကို Website တစ်ခုလုံးရှိ ခေါင်းစဉ်၊ Menu နှင့် စာသားများတွင် အသုံးပြုမည်ဖြစ်ပြီး AI Tools များ၏ ပုံသေဖြေဆိုဘာသာစကားလည်း ဖြစ်ပါသည်။ Game နှင့် Tone ကို သက်ဆိုင်ရာနေရာများတွင် အလိုအလျောက် ဖြည့်ပေးပါသည်။"}</p>
      </section>

      <section className="panel space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="flex items-center gap-3"><span className="section-icon-chip"><Palette className="h-5 w-5"/></span><h2 className="font-semibold">{en ? "Appearance & Theme" : "အသွင်အပြင်နှင့် Theme"}</h2></div>
            <p className="mt-1 text-xs text-muted-foreground">{en ? "Choose a clean look. Changes apply and save instantly." : "ကိုယ်နှစ်သက်တဲ့ ပုံစံကို ရွေးချယ်ပါ။ ပြောင်းလဲမှုကို ချက်ချင်းမြင်ရပြီး အလိုအလျောက် သိမ်းဆည်းပါတယ်။"}</p></div>
          <button type="button" className="btn btn-ghost settings-action-btn text-xs" onClick={() => savePreferences({ ...prefs, theme: "dark", accent: "lime", density: "comfortable", motion: true })}><RotateCcw className="h-4 w-4"/>{en ? "Restore defaults" : "မူလပုံစံ ပြန်ထားရန်"}</button>
        </div>
        <div className="space-y-3">
          <div><h3 className="text-sm font-semibold">{en ? "Color mode" : "အလင်း / အမှောင် ပုံစံ"}</h3><p className="text-xs text-muted-foreground">{en ? "Choose your workspace surface." : "Website နောက်ခံပုံစံကို ရွေးချယ်ပါ။"}</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {([{id:"dark",title:en?"Dark esports":"အမှောင် Esports",desc:en?"Deep contrast, low glare":"အမှောင်နောက်ခံ၊ မျက်စိသက်သာ",bg:"#0b1220",panel:"#1e293b"},{id:"light",title:en?"Light":"အလင်း",desc:en?"Bright, clean surfaces":"တောက်ပပြီး ရှင်းလင်းသောပုံစံ",bg:"#f1f5f9",panel:"#ffffff"}] as const).map((item)=>(
              <button key={item.id} type="button" aria-pressed={prefs.theme===item.id} onClick={()=>updateAppearanceDraft({theme:item.id})} className={`min-h-11 rounded-2xl border-2 p-3 text-left transition active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${prefs.theme===item.id?"border-primary bg-primary/5 ring-2 ring-primary/10":"border-border hover:border-primary/40"}`}>
                <span className="mb-3 block rounded-lg border p-3" style={{background:item.bg,borderColor:item.panel}}><span className="flex gap-1.5"><span className="h-2 w-2 rounded-full bg-lime-400"/><span className="h-2 w-2 rounded-full bg-slate-400"/><span className="h-2 w-2 rounded-full bg-slate-500"/></span><span className="mt-3 block h-7 rounded-md" style={{background:item.panel}}/><span className="mt-2 block h-2 w-2/3 rounded bg-slate-400/50"/></span>
                <span className="flex items-center justify-between text-sm font-semibold">{item.title}{prefs.theme===item.id&&<ShieldCheck className="h-4 w-4 text-primary"/>}</span><span className="mt-1 block text-xs text-muted-foreground">{item.desc}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div><h3 className="text-sm font-semibold">{en?"Accent color":"အဓိကအရောင်"}</h3><p className="text-xs text-muted-foreground">{en?"Buttons, highlights, and active states":"Button၊ Highlight နဲ့ ရွေးချယ်ထားတဲ့ Menu များအတွက်"}</p></div>
          <div className="grid grid-cols-3 gap-2">
            {([{id:"lime",name:en?"Neon lime":"Lime အစိမ်း",color:"#a3e635"},{id:"cyan",name:en?"Cyber cyan":"Cyan အပြာ",color:"#22d3ee"},{id:"violet",name:en?"Cyber violet":"Violet ခရမ်း",color:"#a78bfa"}] as const).map(item=>(
              <button key={item.id} type="button" aria-pressed={prefs.accent===item.id} onClick={()=>updateAppearanceDraft({accent:item.id})} className={`flex min-h-11 min-w-0 items-center gap-2 rounded-2xl border-2 p-3 transition active:scale-[.98] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${prefs.accent===item.id?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                <span className="h-5 w-5 shrink-0 rounded-full ring-2 ring-offset-2 ring-offset-background" style={{backgroundColor:item.color}}/><span className="min-w-0 truncate text-xs font-semibold">{item.name}</span>{prefs.accent===item.id&&<ShieldCheck className="ml-auto h-4 w-4 shrink-0 text-primary"/>}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div><h3 className="text-sm font-semibold">{en?"Layout spacing":"အကွက်အကွာအဝေး"}</h3><p className="text-xs text-muted-foreground">{en?"Choose the amount of space between elements":"အကြောင်းအရာတွေအကြား အကွာအဝေးကို ရွေးချယ်ပါ။"}</p></div>
          <div className="grid gap-2 sm:grid-cols-2">
            {([{id:"comfortable",title:en?"Comfortable":"သက်သောင့်သက်သာ",desc:en?"More space, easier to scan":"အကွာအဝေးပိုရှိပြီး ဖတ်ရလွယ်",gap:"space-y-2"},{id:"compact",title:en?"Compact":"ကျစ်လျစ်",desc:en?"Tighter layout, more on screen":"နေရာချွေတာပြီး အကြောင်းအရာပိုမြင်ရ",gap:"space-y-1"}] as const).map(item=>(
              <button key={item.id} type="button" aria-pressed={prefs.density===item.id} onClick={()=>updateAppearanceDraft({density:item.id})} className={`min-h-11 rounded-2xl border-2 p-3 text-left transition active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${prefs.density===item.id?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                <span className={`mb-2 block rounded-lg bg-secondary/60 p-3 ${item.gap}`}><span className="block h-2 rounded bg-muted-foreground/30"/><span className="block h-2 rounded bg-muted-foreground/30"/><span className="block h-2 rounded bg-muted-foreground/30"/></span>
                <span className="text-sm font-semibold">{item.title}</span><span className="mt-1 block text-xs text-muted-foreground">{item.desc}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-4 min-h-11 rounded-2xl border border-border bg-secondary/30 p-4"><span><span className="block text-sm font-semibold">{en?"Interface animations":"Interface လှုပ်ရှားမှုများ"}</span><span className="mt-1 block text-xs text-muted-foreground">{en?"Turn off motion for a calmer experience":"လှုပ်ရှားမှုများကို ပိတ်ပြီး ပိုငြိမ်သက်စွာ အသုံးပြုနိုင်ပါတယ်။"}</span></span><input type="checkbox" className="h-6 w-6 shrink-0 accent-[var(--primary)]" checked={prefs.motion} onChange={e=>updateAppearanceDraft({motion:e.target.checked})}/></label>
        <GlobalBackgroundSettings language={prefs.language}/>
        
      </section>

            <section className="panel space-y-3">
        <div className="flex items-center gap-3"><span className="section-icon-chip"><Link2 className="h-5 w-5"/></span><h2 className="font-semibold">{en ? "TikTok Account" : "TikTok အကောင့်"}</h2></div>
        <div className="rounded-2xl border border-border bg-secondary/40 p-4 text-sm">
          {!tiktokChecked ? <NeonLoading compact label={en ? "Checking connection..." : "ချိတ်ဆက်မှု စစ်ဆေးနေသည်…"} /> : tiktokError ? <div className="mt-3 space-y-3"><p className="text-sm text-amber-600">{en ? "Could not check TikTok connection." : "TikTok ချိတ်ဆက်မှု စစ်ဆေး၍ မရပါ။"}</p><button type="button" className="btn btn-ghost settings-action-btn" onClick={() => { setTiktokChecked(false); void refreshTikTok(); }}>{en ? "Check again" : "ပြန်စစ်ရန်"}</button></div> : account?.connected ? <div className="mt-3 space-y-3">
            <div className="flex items-center gap-3">{account.avatarUrl && <img src={account.avatarUrl} alt="" className="h-10 w-10 rounded-full"/>}<div><p className="font-medium">{account.displayName || (en ? "TikTok account connected" : "TikTok အကောင့် ချိတ်ဆက်ပြီး")}</p><p className="text-xs text-muted-foreground">{account.mode==="sandbox"?(en?"Test account":"စမ်းသပ်အကောင့်"):(en?"Connected account":"ချိတ်ဆက်ထားသောအကောင့်")}</p></div></div>
            <label className="block text-sm">{en ? "Video to send as a draft (MP4, MOV, WEBM · up to 50 MB)" : "Draft ပို့မည့် Video (MP4, MOV, WEBM · 50 MB အောက်)"}<input className="field mt-1" type="file" accept="video/mp4,video/quicktime,video/webm" onChange={e=>setVideo(e.target.files?.[0]??null)}/></label>
            {video && <p className="text-xs text-muted-foreground">{video.name} · {(video.size/(1024*1024)).toFixed(1)} MB</p>}
            <button type="button" className="btn btn-primary settings-action-btn" onClick={uploadVideo} disabled={uploading||!video}>{uploading ? <NeonLoading compact label={en ? "Uploading..." : "တင်နေသည်…"} /> : <Upload className="h-4 w-4"/>} {en ? "Send to TikTok Drafts" : "TikTok Draft သို့ ပို့ရန်"}</button>
            <p className="text-xs text-muted-foreground">{en ? "Review the draft in your TikTok Inbox before publishing." : "Draft ကို TikTok Inbox မှာ ကိုယ်တိုင်စစ်ဆေးပြီး Post တင်ရပါမယ်။"}</p>
            <button type="button" className="btn btn-ghost settings-action-btn" disabled={!!activeTask} onClick={() => { if (window.confirm(en ? "Disconnect TikTok account?" : "TikTok အကောင့် ချိတ်ဆက်မှု ဖြုတ်မှာ သေချာပါသလား။")) void disconnect(); }}><Unplug className="h-4 w-4"/> {en ? "Disconnect" : "ချိတ်ဆက်မှု ဖြုတ်ရန်"}</button>
          </div> : <div className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">{en ? "Connect your TikTok account to send videos as drafts. A test account is available while the app is being reviewed by TikTok." : "Video များကို Draft အဖြစ် ပို့နိုင်ရန် TikTok အကောင့် ချိတ်ပါ။ TikTok စစ်ဆေးနေဆဲကာလတွင် စမ်းသပ်အကောင့်ကို သုံးနိုင်ပါတယ်။"}</p>
            <div className="flex flex-wrap gap-2">
              <a className={`btn btn-primary settings-action-btn inline-flex ${!tiktokStatus?.sandboxConfigured ? "pointer-events-none opacity-50" : ""}`} href="/api/tiktok/oauth?mode=sandbox" aria-disabled={!tiktokStatus?.sandboxConfigured} tabIndex={tiktokStatus?.sandboxConfigured ? undefined : -1} onClick={e=>{if(!tiktokStatus?.sandboxConfigured)e.preventDefault();}}><Link2 className="h-4 w-4"/> {en ? "Connect test account" : "စမ်းသပ်အကောင့် ချိတ်ရန်"}</a>
              <a className={`btn btn-ghost settings-action-btn inline-flex ${!tiktokStatus?.productionConfigured ? "pointer-events-none opacity-50" : ""}`} href="/api/tiktok/oauth?mode=production" aria-disabled={!tiktokStatus?.productionConfigured} tabIndex={tiktokStatus?.productionConfigured ? undefined : -1} onClick={e=>{if(!tiktokStatus?.productionConfigured)e.preventDefault();}}>{en ? "Connect TikTok account" : "TikTok အကောင့် ချိတ်ရန်"}</a>
            </div>
            {tiktokChecked && !tiktokStatus?.sandboxConfigured && !tiktokStatus?.productionConfigured && <p className="text-xs text-amber-600">{en ? "TikTok connection is not available yet." : "TikTok ချိတ်ဆက်မှု မရသေးပါ။"}</p>}
          </div>}
        </div>
      </section>
    </div>
  );
}
