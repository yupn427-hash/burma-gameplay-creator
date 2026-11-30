import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link2, RefreshCw, ShieldCheck, UserRound, Users, Heart, Video, UserPlus, CalendarDays, Save, BarChart3, TrendingUp, Eye, MessageCircle, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { analyzeConnectedTikTok, analyzeTikTok, growthAdvice, generateGamingGrowthPlan, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask, useCancelableAction } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

type PlanStyle = "highlights" | "tutorials" | "funny" | "mixed";
const goals = [{ value: "Grow followers", my: "Followers တိုးရန်" }, { value: "Grow views", my: "Views တိုးရန်" }, { value: "Increase engagement", my: "Engagement တိုးရန်" }, { value: "Grow LIVE viewers", my: "LIVE ကြည့်သူ တိုးရန်" }];
type ConnectionStatus = { connected: boolean; displayName?: string | null; avatarUrl?: string | null; scopes?: string[]; configuration?: { videoListEnabled?: boolean } };
type TikTokVideoMetric = { id: string; title: string; description: string; coverImageUrl: string | null; shareUrl: string; duration: number | null; createdAt: string | null; views: number; likes: number; comments: number; shares: number };

export const Route = createFileRoute("/tiktok-analyzer")({
  head: () => seo("TikTok Creator Hub", "TikTok account insights and gaming creator growth tools"),
  component: Page,
});

function Page() {
  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);

  const [language, setLanguage] = useState<ResultLanguage>(() => getCreatorPreferences().language);
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [videos, setVideos] = useState<TikTokVideoMetric[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoHistorySaved, setVideoHistorySaved] = useState(false);
  const videoController = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const task = useTask(analyzeConnectedTikTok, "task:tiktok-connected");
  const manualTask = useTask(analyzeTikTok, "task:tiktok-manual");
  const [manual, setManual] = useState({ handle: "", followers: "", avgViews: "", avgLikes: "", posts: "", avgWatch: "" });
  const [goal, setGoal] = useState(goals[0].value);
  const [game, setGame] = useState("");
  const [style, setStyle] = useState<PlanStyle>("mixed");
  const [views, setViews] = useState("");
  const [likes, setLikes] = useState("");
  const [comments, setComments] = useState("");
  const [shares, setShares] = useState("");
  const [savingGrowth, setSavingGrowth] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const saveAction = useCancelableAction(saveGeneratedResult);
  const adviceTask = useTask(growthAdvice, "task:tiktok-growth-advice");
  const planTask = useTask(generateGamingGrowthPlan, "task:tiktok-growth-plan");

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
    const videoMetric = (() => {
    const v = Number(views);
    const total = Number(likes || 0) + Number(comments || 0) + Number(shares || 0);
    return views.trim() && Number.isFinite(v) && v > 0 ? { total, rate: total / v * 100 } : null;
  })();
  const manualReady = Boolean(manual.handle.trim() && Number(manual.followers) > 0 && Number(manual.avgViews) > 0);
  const runManual = () => {
    if (!manualReady) { toast.error(language === "en" ? "Enter your TikTok username, followers and average views." : "TikTok Username၊ Followers နဲ့ Average Views ကို မဖြစ်မနေ ဖြည့်ပါ။"); return; }
    void manualTask.run(manual.handle.trim(), { followers: Number(manual.followers), avgViews: Number(manual.avgViews), avgLikes: Number(manual.avgLikes || 0), posts: Number(manual.posts || 0), avgWatch: Number(manual.avgWatch || 0) }, language);
  };

  const refreshConnection = async () => {
    setChecking(true);
    try {
      const response = await fetch("/api/tiktok/status", { cache: "no-store" });
      const data = await response.json() as ConnectionStatus;
      setConnection(data);
    } catch {
      setConnection({ connected: false });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => { void refreshConnection(); return () => { videoController.current?.abort(); }; }, []);

  const loadTikTokVideos = async () => {
    videoController.current?.abort();
    const controller = new AbortController();
    videoController.current = controller;
    setLoadingVideos(true);
    setVideoError(null);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session?.access_token) throw new Error(language === "en" ? "Please sign in to the app again." : "App အကောင့်ကို ပြန်ဝင်ပါ။");
      if (controller.signal.aborted) return;
      const response = await fetch("/api/tiktok/videos", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        signal: controller.signal,
      });
      const payload = await response.json() as { videos?: TikTokVideoMetric[]; historySaved?: boolean; error?: string };
      if (!response.ok) throw new Error(payload.error ?? (language === "en" ? "Could not retrieve the TikTok video list." : "TikTok Video စာရင်းရယူ၍ မရပါ။"));
      if (controller.signal.aborted) return;
      setVideos(payload.videos ?? []);
      setVideoHistorySaved(Boolean(payload.historySaved));
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
      const message = error instanceof Error ? error.message : (language === "en" ? "Could not retrieve the TikTok video list." : "TikTok Video စာရင်းရယူ၍ မရပါ။");
      setVideoError(message);
      toast.error(message);
    } finally {
      if (videoController.current === controller) { videoController.current = null; setLoadingVideos(false); }
    }
  };

  const result = task.data;
  const stats = result?.stats;
  const cards = stats ? [
    { label: "Followers", value: stats.followers, icon: Users },
    { label: "Following", value: stats.following, icon: UserPlus },
    { label: language === "en" ? "Total likes" : "စုစုပေါင်း Likes", value: stats.likes, icon: Heart },
    { label: language === "en" ? "Videos" : "ဗီဒီယိုအရေအတွက်", value: stats.videos, icon: Video },
  ] : [];

  const save = async () => {
    if (!result) return;
    setSaving(true);
    try {
      const content = [
        `Profile: ${result.profile.displayName}`,
        `Followers: ${result.stats.followers?.toLocaleString()}`,
        `Following: ${result.stats.following?.toLocaleString()}`,
        `Likes: ${result.stats.likes?.toLocaleString()}`,
        `Videos: ${result.stats.videos?.toLocaleString()}`,
        "",
        "AI Overview:",
        result.analysis.overview,
        "",
        "AI Recommendations:",
        ...result.analysis.tips.map((tip, index) => `${index + 1}. ${tip}`),
      ].join("\n");
      await saveAction.run("tiktok-analyzer", result.profile.displayName || "TikTok Account Analysis", content);
      toast.success(language === "en" ? "TikTok analysis saved to your account." : "TikTok သုံးသပ်ချက်ကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      toast.error(e instanceof Error ? e.message : (language === "en" ? "Could not save." : "သိမ်း၍ မရပါ"));
    } finally {
      setSaving(false);
    }
  };

  const saveAdvice = async () => {
    if (!adviceTask.data) return;
    setSavingGrowth(true);
    try {
      await saveAction.run("tiktok-creator-growth", goal, adviceTask.data.map((item, i) => `${i + 1}. ${item}`).join("\n\n"));
      toast.success(language === "en" ? "Growth recommendations saved." : "တိုးတက်ရေး အကြံပြုချက်များ သိမ်းပြီးပါပြီ");
    } catch (e) { if (e instanceof Error && e.name === "AbortError") return; toast.error(e instanceof Error ? e.message : (language === "en" ? "Could not save." : "သိမ်း၍ မရပါ")); }
    finally { setSavingGrowth(false); }
  };
  const saveGrowthPlan = async () => {
    if (!planTask.data) return;
    setSavingPlan(true);
    try {
      await saveAction.run("tiktok-creator-plan", `${game} · ${goal}`, planTask.data.map((item, i) => `${i + 1}. ${item}`).join("\n\n"));
      toast.success(language === "en" ? "7-day plan saved." : "၇ ရက်စာအစီအစဉ် သိမ်းပြီးပါပြီ");
    } catch (e) { toast.error(e instanceof Error ? e.message : (language === "en" ? "Could not save." : "သိမ်း၍ မရပါ")); }
    finally { setSavingPlan(false); }
  };

  return (
    <div>
      <PageHeader title="TikTok Creator Hub" desc="အကောင့်စစ်ဆေးခြင်း၊ စွမ်းဆောင်ရည်သုံးသပ်ခြင်းနှင့် Gaming Content တိုးတက်ရေးကို တစ်နေရာတည်းမှာ စီမံပါ။" />
      {saveAction.loading && <button type="button" className="btn btn-ghost" onClick={saveAction.cancel}>{language === "en" ? "Cancel save" : "သိမ်းမှုရပ်ရန်"}</button>}
      <div className="mb-3"><LanguageSwitch value={language} onChange={(next) => { setLanguage(next); task.reset(); manualTask.reset(); adviceTask.reset(); planTask.reset(); }} /></div>
      <div className="panel mb-5 flex items-start gap-3">
        <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
        <div className="text-sm">
          <p className="font-semibold">Account-owner authorization</p>
          <p className="text-muted-foreground">{language === "en" ? "Data is retrieved only after the account owner signs in to TikTok and grants profile and statistics permissions. Never enter your password on this website." : "အကောင့်ပိုင်ရှင်ကိုယ်တိုင် TikTok မှာ Login ဝင်ပြီး Profile နှင့် Statistics ခွင့်ပြုချက်ပေးမှသာ ဒေတာကို ရယူပါမယ်။ Password ကို ဒီ Website မှာ မထည့်ရပါ။"}</p>
        </div>
      </div>

      <section className="panel mb-5 space-y-4">
        <div><h2 className="font-semibold">Manual Account Audit</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{language === "en" ? "You can enter analytics you already know to receive an AI review without connecting TikTok. Your username or profile link is used only as a record label; the link is not scraped." : "TikTok အကောင့် မချိတ်ဆက်ထားလည်း ကိုယ်တိုင်သိထားသော Analytics အချက်အလက်များ ဖြည့်ပြီး AI သုံးသပ်ချက် ရယူနိုင်ပါသည်။ Username သို့မဟုတ် Profile Link သည် မှတ်တမ်းအမည်အဖြစ်သာ အသုံးပြုမည်ဖြစ်ပြီး Link ကို အလိုအလျောက် scrape မလုပ်ပါ။"}</p></div>
        <div className="mb-1 rounded-lg border border-border bg-secondary/40 p-3 text-sm">
          <p className="font-semibold">{language === "en" ? "Where do I find these numbers?" : "ဒီနံပါတ်တွေကို ဘယ်ကယူရမလဲ?"}</p>
          <p className="mt-1 text-muted-foreground">{language === "en" ? "Find followers and total videos on your TikTok profile. For average views and likes, use your latest 10 videos and divide each total by 10. Enter numbers only; no commas needed." : "Followers နဲ့ Video စုစုပေါင်းကို TikTok Profile မှာ ကြည့်ပါ။ Views နဲ့ Likes ပျမ်းမျှအတွက် နောက်ဆုံး Video ၁၀ ခုကိုပေါင်းပြီး ၁၀ နဲ့စားပါ။ နံပါတ်ပဲထည့်ပါ၊ ကော်မာထည့်စရာမလိုပါ။"}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["handle", language === "en" ? "TikTok Username / Profile Link" : "TikTok Username / Profile Link", "@username", language === "en" ? "Enter your profile username or paste the profile link." : "သင့် TikTok Username ရိုက်ထည့်ပါ၊ သို့မဟုတ် Profile Link ကူးထည့်ပါ။", "@" , true],
            ["followers", "Followers", "12500", language === "en" ? "Current followers shown on your profile." : "သင့် Profile မှာ ပြထားတဲ့ Follower အရေအတွက်။", "👥", true],
            ["avgViews", language === "en" ? "Average Views" : "ပျမ်းမျှ Views", "3200", language === "en" ? "Average views from your latest 10 videos." : "နောက်ဆုံး Video ၁၀ ခုရဲ့ ပျမ်းမျှကြည့်ရှုမှု။", "▶", true],
            ["avgLikes", language === "en" ? "Average Likes" : "ပျမ်းမျှ Likes", "250", language === "en" ? "Average likes from the same 10 videos." : "အဲဒီ Video ၁၀ ခုရဲ့ ပျမ်းမျှ Like အရေအတွက်။", "♥", false],
            ["posts", language === "en" ? "Total Videos Posted" : "တင်ထားတဲ့ Video စုစုပေါင်း", "85", language === "en" ? "Total public videos on your profile." : "သင့် Profile မှာ တင်ထားတဲ့ Video စုစုပေါင်း။", "▣", false],
            ["avgWatch", language === "en" ? "Average Watch (%)" : "ပျမ်းမျှ ကြည့်ရှုမှု (%)", "42", language === "en" ? "From video analytics. Enter 0–100, or leave blank." : "Video Analytics မှာ တွေ့ရတဲ့ ၀ မှ ၁၀၀ ကြား ရာခိုင်နှုန်း။ မသိရင် အလွတ်ထားပါ။", "%", false],
          ] as const).map(([key,label,placeholder,help,unit,required],index) => (
            <label key={key} className="group block rounded-xl border-2 border-border bg-card p-3.5 shadow-sm transition-colors focus-within:border-primary focus-within:bg-primary/5">
              <span className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-secondary text-xs font-bold text-primary">{index+1}</span>
                  {label}
                </span>
                <span className={required ? "rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary" : "rounded-full bg-secondary px-2 py-0.5 text-[10px] text-muted-foreground"}>{required ? (language === "en" ? "REQUIRED" : "မဖြစ်မနေ") : (language === "en" ? "OPTIONAL" : "ရွေးချယ်နိုင်")}</span>
              </span>
              <span className="flex items-center overflow-hidden rounded-lg border border-input bg-background transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                <input className="min-w-0 flex-1 border-0 bg-transparent px-3.5 py-3 text-base font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground focus:ring-0" type={key==="handle"?"text":"number"} inputMode={key==="handle"?"text":"decimal"} min={0} max={key==="avgWatch"?100:1000000000} step={key==="avgWatch"?"0.1":"1"} value={manual[key]} placeholder={placeholder} onChange={(event)=>{setManual((old)=>({...old,[key]:event.target.value}));manualTask.reset();}} />
                <span className="border-l border-border px-3 py-3 text-sm font-semibold text-muted-foreground">{unit}</span>
              </span>
              <span className="mt-2 block text-xs leading-5 text-muted-foreground">{help}</span>
            </label>
          ))}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{language === "en" ? "* Required: username, followers and average views. Likes, total videos and watch percentage can be left blank. Engagement Rate = Average Likes ÷ Average Views × 100." : "* မဖြစ်မနေလိုအပ်သည်မှာ Username၊ Followers နဲ့ Average Views သုံးခုပဲ ဖြစ်ပါတယ်။ Likes၊ Video အရေအတွက်နဲ့ Watch % ကို မသိရင် အလွတ်ထားနိုင်ပါတယ်။ Engagement Rate = Average Likes ÷ Average Views × 100။"}</p>
        <RunButton onCancel={manualTask.cancel} status={manualTask.status} label={language === "en" ? "Run Manual Audit" : "Manual Audit ပြုလုပ်ရန်"} onClick={runManual} />
        <Result status={manualTask.status} error={manualTask.error} onCancel={manualTask.cancel} empty={language === "en" ? "Enter your account metrics and run the audit." : "အချက်အလက်ဖြည့်ပြီး စစ်ဆေးရန် နှိပ်ပါ။"}>
          {manualTask.data && <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">Engagement Rate</p><p className="mt-1 text-xl font-bold text-primary">{manualTask.data.engagement}</p></div><div className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">Views / Followers</p><p className="mt-1 text-xl font-bold text-primary">{manualTask.data.reach}</p></div></div>
            {manualTask.data.tips.map((tip,index)=><div key={index} className="border-t border-border pt-3 text-sm leading-7"><span className="mr-2 font-bold text-primary">{index+1}.</span><BilingualText value={tip} language={language}/></div>)}
            <button type="button" className="btn btn-secondary" onClick={()=>void saveAction.run("tiktok-manual-audit",manual.handle||"TikTok Manual Audit",["Username: "+manual.handle,"Followers: "+manual.followers,"Average views: "+manual.avgViews,"Average likes: "+manual.avgLikes,"Posts: "+manual.posts,"Average watch: "+manual.avgWatch+"%","Engagement: "+manualTask.data!.engagement,"Reach: "+manualTask.data!.reach,...manualTask.data!.tips].join("\n")).then(()=>toast.success(language === "en" ? "Manual audit saved." : "Manual Audit ကို သိမ်းပြီးပါပြီ")).catch((e)=>{if (!(e instanceof Error && e.name === "AbortError")) toast.error(e instanceof Error ? e.message : (language === "en" ? "Could not save." : "သိမ်း၍ မရပါ"));})}>{language === "en" ? "Save" : "သိမ်းရန်"}</button>
          </div>}
        </Result>
      </section>
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><span className="h-px flex-1 bg-border"/>{language === "en" ? "TikTok Account Connection" : "TikTok Official Connection"}<span className="h-px flex-1 bg-border"/></div>

      {checking ? (
        <div className="panel text-sm text-muted-foreground">{language === "en" ? "Checking TikTok connection..." : "TikTok ချိတ်ဆက်မှု စစ်ဆေးနေသည်..."}</div>
      ) : !connection?.connected ? (
        <div className="panel space-y-3">
          <div className="flex items-center gap-2 font-semibold"><UserRound className="h-5 w-5 text-primary" />{language === "en" ? "TikTok account not connected" : "TikTok အကောင့် မချိတ်ဆက်ရသေးပါ"}</div>
          <p className="text-sm leading-6 text-muted-foreground">{language === "en" ? "Open Settings, choose Connect TikTok, and sign in to your account. After granting permission, return here to fetch your statistics." : "Settings ထဲက TikTok ချိတ်ဆက်ရန်ကို နှိပ်ပြီး ကိုယ့်အကောင့်နဲ့ Login ဝင်ပါ။ ခွင့်ပြုချက်ပေးပြီး ပြန်လာပါက ဒီနေရာမှာ Statistics တွေကို ရှာဖွေနိုင်ပါမယ်။"}</p>
          <a className="btn btn-primary inline-flex" href="/settings"><Link2 className="h-4 w-4" />{language === "en" ? "Connect TikTok account" : "TikTok အကောင့် ချိတ်ဆက်ရန်"}</a>
        </div>
      ) : (
        <div className="panel mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {connection.avatarUrl ? <img src={connection.avatarUrl} alt="" className="h-12 w-12 rounded-full" /> : <UserRound className="h-10 w-10 text-muted-foreground" />}
            <div><p className="font-semibold">{connection.displayName || (language === "en" ? "TikTok account connected" : "TikTok အကောင့် ချိတ်ဆက်ပြီး")}</p><p className="text-xs text-success">{language === "en" ? "TikTok login connected" : "TikTok Login ချိတ်ဆက်ထားသည်"}</p></div>
          </div>
          <RunButton onCancel={task.cancel} status={task.status} label={language === "en" ? "Fetch & analyze statistics" : "Statistics ရှာဖွေပြီး သုံးသပ်ရန်"} onClick={() => task.run(language)} />
        </div>
      )}

      <Result status={task.status} error={task.error} onCancel={task.cancel} empty={connection?.connected ? (language === "en" ? "Click the button above to fetch statistics." : "Statistics ရှာဖွေရန် အပေါ်က ခလုတ်ကို နှိပ်ပါ။") : (language === "en" ? "Connect your TikTok account first." : "TikTok အကောင့်ကို အရင်ချိတ်ဆက်ပါ။")}>
        {result && (
          <div className="space-y-4">
            <div className="panel space-y-2">
              <p className="font-semibold">Profile Overview</p>
              <p className="text-sm">{result.profile.displayName} {result.profile.verified ? "✓ Verified" : ""}</p>
              <p className="text-xs text-muted-foreground">Data source: {result.source} · {new Date(result.fetchedAt).toLocaleString()}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {cards.map(({ label, value, icon: Icon }) => (
                <div key={label} className="panel">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="h-4 w-4" />{label}</div>
                  <p className="mt-2 font-display text-2xl font-bold text-primary">{(value ?? 0).toLocaleString()}</p>
                </div>
              ))}
            </div>
            <div className="panel space-y-3">
              <h2 className="font-semibold">{language === "en" ? "AI Account Analysis" : "AI အကောင့်သုံးသပ်ချက်"}</h2>
              <LanguageSwitch value={language} onChange={setLanguage} />
              <BilingualText value={result.analysis.overview} language={language} className="text-sm leading-7" />
              {result.analysis.tips.map((tip, index) => (
                <div key={index} className="flex gap-3 border-t border-border pt-3 text-sm leading-7">
                  <span className="font-display font-bold text-primary">{index + 1}</span>
                  <BilingualText value={tip} language={language} />
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>{saving ? (language === "en" ? "Saving..." : "သိမ်းနေသည်...") : (language === "en" ? "Save" : "သိမ်းရန်")}</button>
            <p className="text-xs text-muted-foreground">{language === "en" ? "Note: Profile statistics and per-video views, likes, comments, and shares are available only with the relevant TikTok permissions. Watch time is not included in the Display API." : "မှတ်ချက် — Profile Statistics နဲ့ Per-video Views, Likes, Comments, Shares တို့ကို သက်ဆိုင်ရာ TikTok ခွင့်ပြုချက်ရရှိမှသာ ပြသနိုင်ပါတယ်။ Display API မှာ Watch Time မပါဝင်ပါ။"}</p>
            <button type="button" className="btn btn-ghost" onClick={() => { task.reset(); void refreshConnection(); }}><RefreshCw className="h-4 w-4" />{language === "en" ? "Refresh" : "ပြန်လည်စစ်ဆေးရန်"}</button>
          </div>
        )}
      </Result>
      {connection?.connected && (
        <section className="panel mb-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">{language === "en" ? "Recent TikTok Video Analytics" : "နောက်ဆုံး TikTok Video Analytics"}</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{language === "en" ? "Fetch up to 20 recent public videos. Each refresh saves a timestamped metrics snapshot to your account." : "မကြာသေးမီက Public Video ၂၀ ခုအထိ ရယူနိုင်ပါတယ်။ ပြန်လည်ရယူတိုင်း Views, Likes, Comments နဲ့ Shares ကို အချိန်မှတ်တမ်းနဲ့ သိမ်းပါမယ်။"}</p>
            </div>
            {connection.configuration?.videoListEnabled && connection.scopes?.includes("video.list") && (
              <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-primary" disabled={loadingVideos} onClick={() => void loadTikTokVideos()}>
                <RefreshCw className={`h-4 w-4 ${loadingVideos ? "animate-spin" : ""}`} />
                {loadingVideos ? (language === "en" ? "Loading..." : "ရယူနေသည်...") : (language === "en" ? "Fetch video list" : "Video စာရင်း ရယူရန်")}
              </button>{loadingVideos && <button type="button" className="btn btn-ghost" onClick={() => { videoController.current?.abort(); setLoadingVideos(false); }}>{language === "en" ? "Cancel" : "ရပ်တန့်ရန်"}</button>}</div>
            )}
          </div>
          {!connection.configuration?.videoListEnabled ? (
            <p className="rounded-lg border border-border bg-secondary/40 p-3 text-sm leading-6 text-muted-foreground">
              {language === "en" ? "Per-video analytics is waiting for TikTok app approval of the video.list scope. Enable TIKTOK_VIDEO_LIST_ENABLED only after the scope is approved in TikTok Developer Portal." : "Per-video Analytics ကို အသုံးပြုရန် TikTok Developer Portal မှ video.list ခွင့်ပြုချက် အရင်အတည်ပြုရပါမယ်။ ခွင့်ပြုချက်ရပြီးမှ Cloudflare Worker မှာ TIKTOK_VIDEO_LIST_ENABLED=true ကို ဖွင့်ပါ။"}
            </p>
          ) : !connection.scopes?.includes("video.list") ? (
            <p className="rounded-lg border border-border bg-secondary/40 p-3 text-sm leading-6 text-muted-foreground">
              {language === "en" ? "Reconnect TikTok from Settings and grant the video.list permission to view your recent public videos." : "နောက်ဆုံး Public Video များကို ကြည့်ရန် Settings မှတစ်ဆင့် TikTok ကို ပြန်ချိတ်ဆက်ပြီး video.list ခွင့်ပြုချက်ပေးပါ။"}
              {" "}<a className="font-semibold text-primary underline" href="/settings">Settings</a>
            </p>
          ) : null}
          {videoError && <p className="text-sm text-destructive">{videoError}</p>}
          {videoHistorySaved && videos.length > 0 && <p className="text-xs text-success">{language === "en" ? "Metrics snapshot saved to your account." : "Analytics မှတ်တမ်းကို အကောင့်ထဲ သိမ်းပြီးပါပြီ။"}</p>}
          {videos.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {videos.map((video) => (
                <article key={video.id} className="overflow-hidden rounded-xl border border-border">
                  <div className="flex gap-3 p-3">
                    {video.coverImageUrl && <img src={video.coverImageUrl} alt="" className="h-24 w-20 shrink-0 rounded-lg object-cover" loading="lazy" />}
                    <div className="min-w-0 flex-1">
                      <a href={video.shareUrl} target="_blank" rel="noreferrer" className="line-clamp-2 text-sm font-semibold hover:text-primary">{video.title}</a>
                      <p className="mt-1 text-xs text-muted-foreground">{video.createdAt ? new Date(video.createdAt).toLocaleDateString() : "Date unavailable"}{video.duration ? ` · ${video.duration}s` : ""}</p>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{video.views.toLocaleString()}</span>
                        <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{video.likes.toLocaleString()}</span>
                        <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{video.comments.toLocaleString()}</span>
                        <span className="inline-flex items-center gap-1"><Share2 className="h-3.5 w-3.5" />{video.shares.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {connection.configuration?.videoListEnabled && connection.scopes?.includes("video.list") && !videos.length && !videoError && (
            <p className="text-sm text-muted-foreground">{language === "en" ? "No video metrics loaded yet. Select the button to fetch your latest public posts." : "Video Analytics မရသေးပါ။ အပေါ်က ခလုတ်ကို နှိပ်ပြီး နောက်ဆုံး Public Video များကို ရယူပါ။"}</p>
          )}
        </section>
      )}
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><TrendingUp className="h-5 w-5 text-primary"/>{language === "en" ? "Account Growth Recommendations" : "အကောင့်တိုးတက်ရေး အကြံပြုချက်"}</div>
        <p className="text-sm text-muted-foreground">{language === "en" ? "Choose a primary goal and get practical experiments to try. Results are not guaranteed." : "အဓိကပန်းတိုင်ကို ရွေးပြီး လက်တွေ့စမ်းသပ်နိုင်သော အကြံပြုချက်များ ရယူပါ။ အောင်မြင်မှုအာမခံချက် မဟုတ်ပါ။"}</p>
        <div className="flex flex-wrap gap-2">{goals.map((item) => <button type="button" key={item.value} onClick={() => { setGoal(item.value); adviceTask.reset(); }} className={`btn ${goal === item.value ? "btn-primary" : "btn-ghost"}`}>{language === "en" ? item.value : item.my}</button>)}</div>
        <RunButton onCancel={adviceTask.cancel} status={adviceTask.status} label={language === "en" ? "Get growth recommendations" : "တိုးတက်ရေး အကြံပြုချက် ရယူရန်"} onClick={() => adviceTask.run(goal, language)}/>
        <Result status={adviceTask.status} error={adviceTask.error} onCancel={adviceTask.cancel} empty={language === "en" ? "Choose a goal to get recommendations." : "ပန်းတိုင်ရွေးပြီး အကြံပြုချက်ရယူပါ။"}>
          <ol className="space-y-2">{adviceTask.data?.map((item,index)=><li key={index} className="flex gap-3 border-t border-border pt-3 text-sm leading-7"><span className="font-bold text-primary">{index+1}.</span><BilingualText value={item} language={language}/></li>)}</ol>
          {adviceTask.data && <button type="button" className="btn btn-secondary mt-3" disabled={savingGrowth} onClick={() => void saveAdvice()}><Save className="h-4 w-4"/>{savingGrowth ? (language === "en" ? "Saving..." : "သိမ်းနေသည်...") : (language === "en" ? "Save" : "သိမ်းရန်")}</button>}
        </Result>
      </section>
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><CalendarDays className="h-5 w-5 text-primary"/>{language === "en" ? "7-Day Gaming Content Plan" : "၇ ရက်စာ Gaming Content Plan"}</div>
        <p className="text-sm text-muted-foreground">{language === "en" ? "Choose a game, goal, and video style to create a 7-day plan." : "ဂိမ်းအမည်၊ ပန်းတိုင်နဲ့ Video Style ကိုရွေးပြီး တစ်ပတ်စာအစီအစဉ် ဖန်တီးပါ။"}</p>
        <input className="field w-full" value={game} onChange={(e)=>setGame(e.target.value)} placeholder={language === "en" ? "Game name — Mobile Legends, PUBG Mobile, Free Fire" : "ဂိမ်းအမည် — Mobile Legends, PUBG Mobile, Free Fire"} maxLength={100}/>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">{language === "en" ? "Goal" : "ပန်းတိုင်"}<select className="field mt-1 w-full" value={goal} onChange={(e)=>setGoal(e.target.value)}>{goals.map((item)=><option key={item.value} value={item.value}>{language === "en" ? item.value : item.my}</option>)}</select></label>
          <label className="block text-sm">{language === "en" ? "Video style" : "Video Style"}<select className="field mt-1 w-full" value={style} onChange={(e)=>setStyle(e.target.value as PlanStyle)}><option value="mixed">{language === "en" ? "Mixed" : "အမျိုးအစားစုံ"}</option><option value="highlights">Gameplay Highlight</option><option value="tutorials">Tips / Tutorial</option><option value="funny">Funny Moments</option></select></label>
        </div>
        <RunButton onCancel={planTask.cancel} status={planTask.status} label={language === "en" ? "Create 7-day plan" : "၇ ရက်စာ Plan ဖန်တီးရန်"} disabled={!game.trim()} onClick={()=>planTask.run(game,goal,style,language)}/>
        <Result status={planTask.status} error={planTask.error} onCancel={planTask.cancel} empty={language === "en" ? "Enter a game name to create your plan." : "ဂိမ်းအမည်ထည့်ပြီး Plan ဖန်တီးပါ။"}>
          <ol className="space-y-3">{planTask.data?.map((item,index)=><li key={index} className="flex gap-3 rounded-lg border border-border p-3 text-sm leading-7"><span className="font-bold text-primary">{index+1}.</span><BilingualText value={item} language={language}/></li>)}</ol>
          {planTask.data && <button type="button" className="btn btn-primary" disabled={savingPlan} onClick={()=>void saveGrowthPlan()}><Save className="h-4 w-4"/>{savingPlan ? (language === "en" ? "Saving..." : "သိမ်းနေသည်...") : (language === "en" ? "Save" : "သိမ်းရန်")}</button>}
        </Result>
      </section>
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><BarChart3 className="h-5 w-5 text-primary"/>Video Performance Calculator</div>
        <p className="text-sm text-muted-foreground">{language === "en" ? "Enter video metrics to calculate the interaction rate." : "ဗီဒီယိုတစ်ခုချင်းစီရဲ့ Analytics ကိုဖြည့်ပြီး Interaction Rate တွက်ပါ။"}</p>
        <div className="grid grid-cols-2 gap-3">
          {([["views","Views",views,setViews],["likes","Likes",likes,setLikes],["comments","Comments",comments,setComments],["shares","Shares",shares,setShares]] as const).map(([key,label,value,setter])=><label key={key} className="block text-sm"><span className="mb-1 block">{label}{key==="views"?" *":""}</span><input className="field w-full" type="number" min={key==="views"?1:0} value={value} onChange={(e)=>setter(e.target.value)} placeholder="0"/></label>)}
        </div>
        {videoMetric && <div className="rounded-lg bg-secondary p-4"><p className="text-xs text-muted-foreground">Interaction Rate</p><p className="text-2xl font-bold text-primary">{videoMetric.rate.toFixed(2)}%</p><p className="text-xs text-muted-foreground">Interactions: {videoMetric.total.toLocaleString()} · (Likes + Comments + Shares) ÷ Views × 100</p></div>}
        <p className="text-xs text-muted-foreground">{language === "en" ? "This calculation applies only to the video metrics you enter and does not replace TikTok official analytics." : "ဤတွက်ချက်မှုသည် ကိုယ်တိုင်ဖြည့်ထားသော Video တစ်ခုအတွက်သာဖြစ်ပြီး TikTok တရားဝင် Analytics အားလုံးကို အစားမထိုးပါ။"}</p>
      </section>
    </div>
  );
}
