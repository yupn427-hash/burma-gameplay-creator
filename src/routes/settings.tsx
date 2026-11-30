import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Link2, Upload, Unplug, UserRound, Brain, Palette, Database, ShieldCheck, Download, LogOut, Save, RotateCcw } from "lucide-react";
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
  const [profile, setProfile] = useState({ displayName: "", channelName: "", avatarUrl: "", email: "" });
  const [profileBusy, setProfileBusy] = useState(false);
  const [tiktokStatus, setTiktokStatus] = useState<{ productionConfigured: boolean; sandboxConfigured: boolean } | null>(null);
  const [account, setAccount] = useState<TikTokStatus | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [counts, setCounts] = useState<{ ideas: number | null; plans: number | null; highlights: number | null }>({ ideas: null, plans: null, highlights: null });
  const [dataBusy, setDataBusy] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const activeController = useRef<AbortController | null>(null);
  const [activeTask, setActiveTask] = useState<string | null>(null);
  const beginTask = (name: string) => { activeController.current?.abort(); const controller = new AbortController(); activeController.current = controller; setActiveTask(name); return controller; };
  const finishTask = (controller: AbortController) => { if (activeController.current === controller) { activeController.current = null; setActiveTask(null); } };
  const cancelTask = () => { activeController.current?.abort(); activeController.current = null; setActiveTask(null); setProfileBusy(false); setDataBusy(false); setUploading(false); };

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
        setProfile({ displayName: "", channelName: "", avatarUrl: "", email: user.email ?? "" });
        const { data: row } = await supabase.from("profiles").select("display_name, channel_name, avatar_url").eq("id", user.id).maybeSingle();
        setProfile({ displayName: row?.display_name ?? String(user.user_metadata?.display_name ?? ""), channelName: row?.channel_name ?? "", avatarUrl: row?.avatar_url ?? "", email: user.email ?? "" });
        const [ideas, plans, highlights] = await Promise.all([
          supabase.from("content_ideas").select("id", { count: "exact", head: true }).eq("user_id", user.id),
          supabase.from("posting_plans").select("id", { count: "exact", head: true }).eq("user_id", user.id),
          supabase.from("saved_highlights").select("id", { count: "exact", head: true }).eq("user_id", user.id),
        ]);
        setCounts({ ideas: ideas.error ? null : ideas.count ?? 0, plans: plans.error ? null : plans.count ?? 0, highlights: highlights.error ? null : highlights.count ?? 0 });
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
      channel_name: profile.channelName.trim() || null,
      avatar_url: profile.avatarUrl.trim() || null,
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

  const exportData = async () => {
    const controller = beginTask("export");
    setDataBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("ဒေတာ Export လုပ်ရန် အကောင့်ဝင်ပါ");
          const uid = data.user.id;
      const [profileRows, ideaRows, planRows, highlightRows, analysisRows, reviewRows, tiktokRows, statsRows] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", uid).abortSignal(controller.signal),
        supabase.from("content_ideas").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("posting_plans").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("saved_highlights").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("gameplay_analyses").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("video_reviews").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("tiktok_accounts").select("*").eq("user_id", uid).abortSignal(controller.signal),
        supabase.from("tiktok_video_stats").select("*").eq("user_id", uid).abortSignal(controller.signal),
      ]);
      const results = [profileRows, ideaRows, planRows, highlightRows, analysisRows, reviewRows, tiktokRows, statsRows];
      if (results.some((result) => result.error)) throw new Error("ဒေတာအချို့ကို Export မလုပ်နိုင်ပါ");
      const output: Record<string, unknown> = {
        exportedAt: new Date().toISOString(),
        account: { id: uid, email: data.user.email },
        preferences: prefs,
        profiles: profileRows.data ?? [],
        content_ideas: ideaRows.data ?? [],
        posting_plans: planRows.data ?? [],
        saved_highlights: highlightRows.data ?? [],
        gameplay_analyses: analysisRows.data ?? [],
        video_reviews: reviewRows.data ?? [],
        tiktok_accounts: tiktokRows.data ?? [],
        tiktok_video_stats: statsRows.data ?? [],
      };
      const blob = new Blob([JSON.stringify(output, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = "burma-gameplay-creator-data.json"; a.click(); URL.revokeObjectURL(url);
      toast.success("သင့်ဒေတာ Export လုပ်ပြီးပါပြီ");
    } catch (error) { if (!(error instanceof Error && error.name === "AbortError")) toast.error(error instanceof Error ? error.message : "Export မအောင်မြင်ပါ"); }
    finally { finishTask(controller); setDataBusy(false); }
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

      <section className="panel space-y-4">
        <div className="flex items-center gap-2"><UserRound className="h-5 w-5 text-primary" /><h2 className="font-semibold">{en ? "Creator Profile" : "Creator Profile"}</h2></div>
        {signedIn ? <>
          <p className="text-xs text-muted-foreground">Account: {profile.email}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{en ? "Creator Name" : "Creator Name"}<input className="field mt-1" maxLength={80} value={profile.displayName} onChange={e=>setProfile({...profile,displayName:e.target.value})} placeholder={en ? "Your name" : "သင့်အမည်"} /></label>
            <label className="text-sm">{en ? "Channel Name" : "Channel Name"}<input className="field mt-1" maxLength={80} value={profile.channelName} onChange={e=>setProfile({...profile,channelName:e.target.value})} placeholder={en ? "e.g. MM Gamer" : "ဥပမာ - MM Gamer"} /></label>
            <label className="text-sm sm:col-span-2">{en ? "Profile Image URL" : "Profile ပုံ URL"}<input className="field mt-1" type="url" maxLength={500} value={profile.avatarUrl} onChange={e=>setProfile({...profile,avatarUrl:e.target.value})} placeholder="https://..." /></label>
          </div>
          <button type="button" className="btn btn-primary settings-action-btn" onClick={saveProfile} disabled={profileBusy}>{profileBusy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Save className="h-4 w-4"/>} {en ? "Save" : "သိမ်းရန်"}</button>
        </> : <p className="text-sm text-muted-foreground">{en ? "Sign in to save your creator profile." : "Creator Profile သိမ်းရန် အကောင့်ဝင်ပါ။"} <a className="text-primary underline" href="/auth">{en ? "Sign in" : "အကောင့်ဝင်ရန်"}</a></p>}
      </section>

      <section className="panel space-y-4">
        <div className="flex items-center gap-2"><Brain className="h-5 w-5 text-primary"/><h2 className="font-semibold">{en ? "Website & AI Preferences" : "Website နှင့် AI ဆက်တင်များ"}</h2></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">{en ? "Website Language" : "Website ဘာသာစကား"}<select className="field mt-1" value={prefs.language} onChange={e=>updatePref("language",e.target.value as Preferences["language"])}><option value="my">မြန်မာဘာသာ</option><option value="en">English</option></select></label>
          <label className="text-sm">{en ? "Primary Game" : "အဓိကကစားသည့် Game"}<input className="field mt-1" maxLength={80} value={prefs.game} onChange={e=>updatePref("game",e.target.value)} placeholder={en ? "e.g. Mobile Legends" : "ဥပမာ - Mobile Legends"}/></label>
          <label className="text-sm">{en ? "Content Tone" : "Content Tone"}<select className="field mt-1" value={prefs.tone} onChange={e=>updatePref("tone",e.target.value as Preferences["tone"])}><option value="competitive">Competitive</option><option value="funny">Funny</option><option value="professional">Professional</option><option value="friendly">Friendly</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "This language applies across the website interface and is also used as the default response language for AI tools. Your game and tone preferences are reused where relevant." : "ဤဘာသာစကားကို Website တစ်ခုလုံးရှိ ခေါင်းစဉ်၊ Menu နှင့် စာသားများတွင် အသုံးပြုမည်ဖြစ်ပြီး AI Tools များ၏ ပုံသေဖြေဆိုဘာသာစကားလည်း ဖြစ်ပါသည်။ Game နှင့် Tone ကို သက်ဆိုင်ရာနေရာများတွင် အလိုအလျောက် ဖြည့်ပေးပါသည်။"}</p>
      </section>

      <section className="panel space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="flex items-center gap-2"><Palette className="h-5 w-5 text-primary"/><h2 className="font-semibold">{en ? "Appearance & Theme" : "အသွင်အပြင်နှင့် Theme"}</h2></div>
            <p className="mt-1 text-xs text-muted-foreground">{en ? "Choose a clean look. Changes preview instantly; save to keep them." : "ကိုယ်နှစ်သက်တဲ့ ပုံစံကို ရွေးချယ်ပါ။ ပြောင်းလဲမှုကို ချက်ချင်းမြင်ရပြီး သိမ်းဆည်းနိုင်ပါတယ်။"}</p></div>
          <button type="button" className="btn btn-ghost settings-action-btn text-xs" onClick={() => savePreferences({ ...prefs, theme: "dark", accent: "lime", density: "comfortable", motion: true })}><RotateCcw className="h-4 w-4"/>{en ? "Restore defaults" : "မူလပုံစံ ပြန်ထားရန်"}</button>
        </div>
        <div className="space-y-3">
          <div><h3 className="text-sm font-semibold">{en ? "Color mode" : "အလင်း / အမှောင် ပုံစံ"}</h3><p className="text-xs text-muted-foreground">{en ? "Choose your workspace surface." : "Website နောက်ခံပုံစံကို ရွေးချယ်ပါ။"}</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {([{id:"dark",title:en?"Dark esports":"Dark Esports",desc:en?"Deep contrast, low glare":"အမှောင်နောက်ခံ၊ မျက်စိသက်သာ",bg:"#0b1220",panel:"#1e293b"},{id:"light",title:en?"Light":"Light",desc:en?"Bright, clean surfaces":"တောက်ပပြီး ရှင်းလင်းသောပုံစံ",bg:"#f1f5f9",panel:"#ffffff"}] as const).map((item)=>(
              <button key={item.id} type="button" aria-pressed={prefs.theme===item.id} onClick={()=>updateAppearanceDraft({theme:item.id})} className={`rounded-xl border-2 p-3 text-left transition ${prefs.theme===item.id?"border-primary bg-primary/5 ring-2 ring-primary/10":"border-border hover:border-primary/40"}`}>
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
              <button key={item.id} type="button" aria-pressed={prefs.accent===item.id} onClick={()=>updateAppearanceDraft({accent:item.id})} className={`flex min-w-0 items-center gap-2 rounded-xl border-2 p-3 text-left ${prefs.accent===item.id?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                <span className="h-5 w-5 shrink-0 rounded-full ring-2 ring-offset-2 ring-offset-background" style={{backgroundColor:item.color}}/><span className="min-w-0 truncate text-xs font-semibold">{item.name}</span>{prefs.accent===item.id&&<ShieldCheck className="ml-auto h-4 w-4 shrink-0 text-primary"/>}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div><h3 className="text-sm font-semibold">{en?"Layout spacing":"အကွက်အကွာအဝေး"}</h3><p className="text-xs text-muted-foreground">{en?"Choose the amount of space between elements":"အကြောင်းအရာတွေအကြား အကွာအဝေးကို ရွေးချယ်ပါ။"}</p></div>
          <div className="grid gap-2 sm:grid-cols-2">
            {([{id:"comfortable",title:en?"Comfortable":"သက်သောင့်သက်သာ",desc:en?"More space, easier to scan":"အကွာအဝေးပိုရှိပြီး ဖတ်ရလွယ်",gap:"space-y-2"},{id:"compact",title:en?"Compact":"ကျစ်လျစ်",desc:en?"Tighter layout, more on screen":"နေရာချွေတာပြီး အကြောင်းအရာပိုမြင်ရ",gap:"space-y-1"}] as const).map(item=>(
              <button key={item.id} type="button" aria-pressed={prefs.density===item.id} onClick={()=>updateAppearanceDraft({density:item.id})} className={`rounded-xl border-2 p-3 text-left ${prefs.density===item.id?"border-primary bg-primary/5":"border-border hover:border-primary/40"}`}>
                <span className={`mb-2 block rounded-lg bg-secondary/60 p-3 ${item.gap}`}><span className="block h-2 rounded bg-muted-foreground/30"/><span className="block h-2 rounded bg-muted-foreground/30"/><span className="block h-2 rounded bg-muted-foreground/30"/></span>
                <span className="text-sm font-semibold">{item.title}</span><span className="mt-1 block text-xs text-muted-foreground">{item.desc}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-secondary/30 p-4"><span><span className="block text-sm font-semibold">{en?"Interface animations":"Interface Animation"}</span><span className="mt-1 block text-xs text-muted-foreground">{en?"Turn off motion for a calmer experience":"လှုပ်ရှားမှုများကို ပိတ်ပြီး ပိုငြိမ်သက်စွာ အသုံးပြုနိုင်ပါတယ်။"}</span></span><input type="checkbox" className="h-5 w-5 shrink-0 accent-[var(--primary)]" checked={prefs.motion} onChange={e=>updateAppearanceDraft({motion:e.target.checked})}/></label>
        <GlobalBackgroundSettings language={prefs.language}/>
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4"><button type="button" className="btn btn-primary settings-action-btn" onClick={()=>savePreferences(prefs)}><Save className="h-4 w-4"/>{en?"Save":"သိမ်းရန်"}</button><span className="text-xs text-muted-foreground">{en?"Preview is instant. Save to keep after reopening.":"ရွေးချယ်မှုကို ချက်ချင်းမြင်ရပါမယ်။ နောက်တစ်ကြိမ်ဝင်တဲ့အခါ ဆက်သုံးနိုင်ဖို့ သိမ်းဆည်းပါ။"}</span></div>
      </section>

      <section className="panel space-y-4">
        <div className="flex items-center gap-2"><Database className="h-5 w-5 text-primary"/><h2 className="font-semibold">{en ? "Account & Data" : "အကောင့်နှင့် ဒေတာ"}</h2></div>
        <div className="grid grid-cols-3 gap-2">
          <div className="min-w-0 rounded-lg bg-secondary/60 p-3"><p className="text-xs text-muted-foreground">{en ? "Saved Content" : "သိမ်းထားသော Content"}</p><p className="text-xl font-bold tabular-nums">{counts.ideas ?? "—"}</p></div>
          <div className="min-w-0 rounded-lg bg-secondary/60 p-3"><p className="text-xs text-muted-foreground">{en ? "Planner" : "အစီအစဉ်"}</p><p className="text-xl font-bold tabular-nums">{counts.plans ?? "—"}</p></div>
          <div className="min-w-0 rounded-lg bg-secondary/60 p-3"><p className="text-xs text-muted-foreground">{en ? "Highlights" : "Highlight များ"}</p><p className="text-xl font-bold tabular-nums">{counts.highlights ?? "—"}</p></div>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "Saved record counts only; these are not AI request quotas." : "သိမ်းထားသော အချက်အလက်အရေအတွက်သာ ဖြစ်ပြီး AI အသုံးပြုခွင့် quota မဟုတ်ပါ။"}</p>
        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <button type="button" className="btn btn-primary settings-action-btn" onClick={exportData} disabled={!signedIn || dataBusy}>{dataBusy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Download className="h-4 w-4"/>} {en ? "Export Data" : "ဒေတာ Export လုပ်ရန်"}</button>
          {signedIn && <button type="button" className="btn btn-ghost settings-action-btn" onClick={signOut}><LogOut className="h-4 w-4"/> {en ? "Sign out" : "အကောင့်မှ ထွက်ရန်"}</button>}
        </div>
        {!signedIn && <p className="text-xs text-muted-foreground">{en ? "Sign in to view account counts and export your data." : "အကောင့်ဝင်ထားမှ ဒေတာအရေအတွက်နှင့် Export ကို အသုံးပြုနိုင်ပါမည်။"}</p>}
      </section>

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
        <a className="btn btn-ghost inline-flex" href="https://developers.tiktok.com/" target="_blank" rel="noreferrer">{en ? "Open TikTok for Developers" : "TikTok for Developers ဖွင့်ရန်"}</a>
      </section>
    </div>
  );
}
