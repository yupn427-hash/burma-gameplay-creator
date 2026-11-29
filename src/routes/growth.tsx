import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BarChart3, CalendarDays, Save, Sparkles } from "lucide-react";
import { growthAdvice, generateGamingGrowthPlan, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/growth")({
  head: () => seo("TikTok တိုးတက်ရေး အကြံပေး", "Gaming creator များအတွက် AI တိုးတက်ရေးအစီအစဉ်နှင့် စွမ်းဆောင်ရည်တွက်ချက်မှု"),
  component: Page,
});

const goals = ["Followers တိုးရန်", "Views တိုးရန်", "Engagement တိုးရန်", "LIVE ကြည့်သူ တိုးရန်"];
type PlanStyle = "highlights" | "tutorials" | "funny" | "mixed";

function Page() {
  const [goal, setGoal] = useState(goals[0]);
  const [game, setGame] = useState("");
  const [style, setStyle] = useState<PlanStyle>("mixed");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [saving, setSaving] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [views, setViews] = useState("");
  const [likes, setLikes] = useState("");
  const [comments, setComments] = useState("");
  const [shares, setShares] = useState("");
  const t = useTask(growthAdvice);
  const plan = useTask(generateGamingGrowthPlan);

  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);
  const metric = useMemo(() => {
    const v = Number(views);
    const interactions = Number(likes || 0) + Number(comments || 0) + Number(shares || 0);
    if (!views.trim() || !Number.isFinite(v) || v <= 0) return null;
    return { interactions, rate: (interactions / v) * 100 };
  }, [views, likes, comments, shares]);

  const save = async () => {
    if (!t.data) return;
    setSaving(true);
    try {
      await saveGeneratedResult("growth", goal, t.data.map((item, i) => `${i + 1}. ${item}`).join("\n\n"));
      toast.success("တိုးတက်ရေး အကြံပြုချက်များကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) { toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
    finally { setSaving(false); }
  };
  const savePlan = async () => {
    if (!plan.data) return;
    setSavingPlan(true);
    try {
      await saveGeneratedResult("gaming-growth-plan", `${game} · ${goal}`, plan.data.map((item, i) => `${i + 1}. ${item}`).join("\n\n"));
      toast.success("၇ ရက်စာ အစီအစဉ်ကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) { toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
    finally { setSavingPlan(false); }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="TikTok တိုးတက်ရေး အကြံပေး" desc="Gaming Content အတွက် AI အကြံပြုချက်၊ ၇ ရက်စာအစီအစဉ်နှင့် ကိုယ်တိုင်ဖြည့်သွင်းသော စွမ်းဆောင်ရည်တွက်ချက်မှု။" />
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><CalendarDays className="h-5 w-5 text-primary" />၇ ရက်စာ Gaming Content Plan</div>
        <div><label htmlFor="growth-game" className="mb-1 block text-sm font-medium">ဂိမ်းအမည်</label><input id="growth-game" className="field w-full" value={game} onChange={(e) => setGame(e.target.value)} placeholder="ဥပမာ — Mobile Legends, PUBG Mobile, Free Fire" maxLength={100} /></div>
        <div><label className="mb-1 block text-sm font-medium">အဓိက ပန်းတိုင်</label><select className="field w-full" value={goal} onChange={(e) => setGoal(e.target.value)}>{goals.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
        <div><label className="mb-1 block text-sm font-medium">ဗီဒီယိုပုံစံ</label><select className="field w-full" value={style} onChange={(e) => setStyle(e.target.value as PlanStyle)}><option value="mixed">အမျိုးအစားစုံ</option><option value="highlights">Gameplay Highlight</option><option value="tutorials">သင်ခန်းစာ / Tips</option><option value="funny">ရယ်စရာ အခိုက်အတန့်</option></select></div>
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); plan.reset(); t.reset(); }} />
        <RunButton status={plan.status} label="AI ဖြင့် ၇ ရက်စာ အစီအစဉ် ဖန်တီးရန်" disabled={!game.trim()} onClick={() => plan.run(game, goal, style, language)} />
        <Result status={plan.status} error={plan.error} empty="ဂိမ်းအမည်ထည့်ပြီး အစီအစဉ် ဖန်တီးပါ။">
          <ol className="space-y-3">{plan.data?.map((item, i) => <li key={i} className="panel flex gap-3 text-sm leading-7"><span className="font-display font-bold text-primary">{i + 1}</span><BilingualText value={item} language={language} /></li>)}</ol>
          {plan.data && <button className="btn btn-primary" disabled={savingPlan} onClick={() => void savePlan()}><Save className="h-4 w-4" />{savingPlan ? "သိမ်းနေသည်..." : "အစီအစဉ် သိမ်းရန်"}</button>}
        </Result>
      </section>
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><Sparkles className="h-5 w-5 text-primary" />တိုးတက်ရေး စမ်းသပ်ချက်များ</div>
        <p className="text-sm text-muted-foreground">ပန်းတိုင်တစ်ခုရွေးပြီး လက်တွေ့စမ်းသပ်နိုင်သော အကြံပြုချက် ၆ ခု ရယူပါ။</p>
        <div className="flex flex-wrap gap-2">{goals.map((g) => <button key={g} onClick={() => { setGoal(g); t.reset(); }} className={`btn ${goal === g ? "btn-primary" : "btn-ghost"}`}>{g}</button>)}</div>
        <RunButton status={t.status} label="အကြံပြုချက် ယူရန်" onClick={() => t.run(goal, language)} />
        <Result status={t.status} error={t.error} empty="အကြံပြုချက် ရယူရန် ပန်းတိုင်တစ်ခု ရွေးပါ။">
          <ol className="space-y-2">{t.data?.map((item, i) => <li key={i} className="panel flex gap-3 text-sm leading-7"><span className="font-display font-bold text-primary">{i + 1}</span><BilingualText value={item} language={language} /></li>)}</ol>
          {t.data && <button className="btn btn-primary mt-3" disabled={saving} onClick={() => void save()}><Save className="h-4 w-4" />{saving ? "သိမ်းနေသည်..." : "အကြံပြုချက်များ သိမ်းရန်"}</button>}
        </Result>
      </section>
      <section className="panel space-y-4">
        <div className="flex items-center gap-2 font-semibold"><BarChart3 className="h-5 w-5 text-primary" />ဗီဒီယို စွမ်းဆောင်ရည် အမြန်တွက်ချက်ရန်</div>
        <p className="text-sm text-muted-foreground">TikTok Analytics မှ ဗီဒီယိုတစ်ခု၏ Views၊ Likes၊ Comments နှင့် Shares ကို ကိုယ်တိုင်ဖြည့်ပါ။</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="growth-views" className="mb-1 block text-xs">Views *</label><input id="growth-views" className="field w-full" type="number" min="1" value={views} onChange={(e) => setViews(e.target.value)} placeholder="1000" /></div>
          <div><label htmlFor="growth-likes" className="mb-1 block text-xs">Likes</label><input id="growth-likes" className="field w-full" type="number" min="0" value={likes} onChange={(e) => setLikes(e.target.value)} placeholder="0" /></div>
          <div><label htmlFor="growth-comments" className="mb-1 block text-xs">Comments</label><input id="growth-comments" className="field w-full" type="number" min="0" value={comments} onChange={(e) => setComments(e.target.value)} placeholder="0" /></div>
          <div><label htmlFor="growth-shares" className="mb-1 block text-xs">Shares</label><input id="growth-shares" className="field w-full" type="number" min="0" value={shares} onChange={(e) => setShares(e.target.value)} placeholder="0" /></div>
        </div>
        {metric && <div className="rounded-lg bg-secondary p-4"><p className="text-sm text-muted-foreground">Views အပေါ် အခြေခံသော Interaction Rate</p><p className="font-display text-2xl font-bold text-primary">{metric.rate.toFixed(2)}%</p><p className="text-xs text-muted-foreground">စုစုပေါင်း Interactions: {metric.interactions.toLocaleString()} · (Likes + Comments + Shares) ÷ Views × 100</p></div>}
        <p className="text-xs text-muted-foreground">မှတ်ချက် — ဤတွက်ချက်မှုသည် ထည့်သွင်းထားသော ဗီဒီယိုတစ်ခုအတွက်သာဖြစ်ပြီး TikTok ၏ တရားဝင် Analytics အားလုံးကို အစားမထိုးပါ။</p>
      </section>
    </div>
  );
}
