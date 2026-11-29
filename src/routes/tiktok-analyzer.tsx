import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link2, RefreshCw, ShieldCheck, UserRound, Users, Heart, Video, UserPlus } from "lucide-react";
import { analyzeConnectedTikTok, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

type ConnectionStatus = { connected: boolean; displayName?: string | null; avatarUrl?: string | null; scopes?: string[] };

export const Route = createFileRoute("/tiktok-analyzer")({
  head: () => seo("TikTok အကောင့် စစ်ဆေး", "ကိုယ်တိုင်ချိတ်ဆက်ထားသော TikTok အကောင့်၏ Profile Statistics ကို AI ဖြင့် ခွဲခြမ်းစိတ်ဖြာပါ"),
  component: Page,
});

function Page() {\n  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);\n
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const task = useTask(analyzeConnectedTikTok);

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

  useEffect(() => { void refreshConnection(); }, []);

  const result = task.data;
  const stats = result?.stats;
  const cards = stats ? [
    { label: "Followers", value: stats.followers, icon: Users },
    { label: "Following", value: stats.following, icon: UserPlus },
    { label: "စုစုပေါင်း Likes", value: stats.likes, icon: Heart },
    { label: "ဗီဒီယိုအရေအတွက်", value: stats.videos, icon: Video },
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
      await saveGeneratedResult("tiktok-analyzer", result.profile.displayName || "TikTok Account Analysis", content);
      toast.success("TikTok သုံးသပ်ချက်ကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="TikTok အကောင့် စစ်ဆေး" desc="ကိုယ့် TikTok အကောင့်ကို Login ဝင်ချိတ်ဆက်ပြီး ရရှိနိုင်သော Profile Statistics များကို AI ဖြင့် သုံးသပ်ပါ။" />
      <div className="mb-3"><LanguageSwitch value={language} onChange={(next) => { setLanguage(next); task.reset(); }} /></div>\n      <div className="panel mb-5 flex items-start gap-3">
        <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
        <div className="text-sm">
          <p className="font-semibold">Account-owner authorization</p>
          <p className="text-muted-foreground">အကောင့်ပိုင်ရှင်ကိုယ်တိုင် TikTok မှာ Login ဝင်ပြီး Profile နှင့် Statistics ခွင့်ပြုချက်ပေးမှသာ ဒေတာကို ရယူပါမယ်။ Password ကို ဒီ Website မှာ မထည့်ရပါ။</p>
        </div>
      </div>

      {checking ? (
        <div className="panel text-sm text-muted-foreground">TikTok ချိတ်ဆက်မှု စစ်ဆေးနေသည်...</div>
      ) : !connection?.connected ? (
        <div className="panel space-y-3">
          <div className="flex items-center gap-2 font-semibold"><UserRound className="h-5 w-5 text-primary" />TikTok အကောင့် မချိတ်ဆက်ရသေးပါ</div>
          <p className="text-sm leading-6 text-muted-foreground">Settings ထဲက TikTok ချိတ်ဆက်ရန်ကို နှိပ်ပြီး ကိုယ့်အကောင့်နဲ့ Login ဝင်ပါ။ ခွင့်ပြုချက်ပေးပြီး ပြန်လာပါက ဒီနေရာမှာ Statistics တွေကို ရှာဖွေနိုင်ပါမယ်။</p>
          <a className="btn btn-primary inline-flex" href="/settings"><Link2 className="h-4 w-4" />TikTok အကောင့် ချိတ်ဆက်ရန်</a>
        </div>
      ) : (
        <div className="panel mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {connection.avatarUrl ? <img src={connection.avatarUrl} alt="" className="h-12 w-12 rounded-full" /> : <UserRound className="h-10 w-10 text-muted-foreground" />}
            <div><p className="font-semibold">{connection.displayName || "TikTok အကောင့် ချိတ်ဆက်ပြီး"}</p><p className="text-xs text-success">TikTok Login ချိတ်ဆက်ထားသည်</p></div>
          </div>
          <RunButton status={task.status} label="Statistics ရှာဖွေပြီး သုံးသပ်ရန်" onClick={() => task.run(language)} />
        </div>
      )}

      <Result status={task.status} error={task.error} empty={connection?.connected ? "Statistics ရှာဖွေရန် အပေါ်က ခလုတ်ကို နှိပ်ပါ။" : "TikTok အကောင့်ကို အရင်ချိတ်ဆက်ပါ။"}>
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
              <h2 className="font-semibold">AI အကောင့်သုံးသပ်ချက်</h2>
              <LanguageSwitch value={language} onChange={setLanguage} />
              <BilingualText value={result.analysis.overview} language={language} className="text-sm leading-7" />
              {result.analysis.tips.map((tip, index) => (
                <div key={index} className="flex gap-3 border-t border-border pt-3 text-sm leading-7">
                  <span className="font-display font-bold text-primary">{index + 1}</span>
                  <BilingualText value={tip} language={language} />
                </div>
              ))}
            </div>
            <button className="btn btn-primary" disabled={saving} onClick={() => void save()}>{saving ? "သိမ်းနေသည်..." : "အကောင့်ထဲ သိမ်းရန်"}</button>
            <p className="text-xs text-muted-foreground">မှတ်ချက် — TikTok API မှ ခွင့်ပြုထားသော Followers, Following, Likes နှင့် Video Count ကိုသာ ပြထားသည်။ Per-video Views, Watch Time နှင့် ပရိသတ်အသေးစိတ်စာရင်းများ မပါဝင်ပါ။</p>
            <button className="btn btn-ghost" onClick={() => { task.reset(); void refreshConnection(); }}><RefreshCw className="h-4 w-4" />ပြန်လည်စစ်ဆေးရန်</button>
          </div>
        )}
      </Result>
    </div>
  );
}
