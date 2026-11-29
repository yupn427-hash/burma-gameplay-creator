import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { growthAdvice, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/growth")({
  head: () => seo("TikTok တိုးတက်ရေး အကြံပေး", "Followers နှင့် Views တိုးရန် အကြံပြုချက်များ"),
  component: Page,
});

const goals = ["Followers တိုးရန်", "Views တိုးရန်", "Engagement တိုးရန်", "LIVE ကြည့်သူ တိုးရန်"];

function Page() {\n  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);\n
  const [goal, setGoal] = useState("");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [saving, setSaving] = useState(false);
  const t = useTask(growthAdvice);

  const save = async () => {
    if (!t.data) return;
    setSaving(true);
    try {
      const content = t.data.map((item, index) => `${index + 1}. ${item}`).join("\n\n");
      await saveGeneratedResult("growth", goal, content);
      toast.success("တိုးတက်ရေး အကြံပြုချက်များကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="TikTok တိုးတက်ရေး အကြံပေး" desc="သင့်ပန်းတိုင် ရွေးပြီး အကြံပြုချက် ယူပါ။" />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {goals.map((g) => <button key={g} onClick={() => setGoal(g)} className={`btn ${goal === g ? "btn-primary" : "btn-ghost"}`}>{g}</button>)}
      </div>
      <div className="mb-3"><LanguageSwitch value={language} onChange={(next) => { setLanguage(next); t.reset(); }} /></div>\n      <div className="mb-5"><RunButton status={t.status} label="အကြံပြုချက် ယူရန်" onClick={() => t.run(goal, language)} /></div>
      <Result status={t.status} error={t.error} empty="ပန်းတိုင် တစ်ခု ရွေးပါ။">
        <LanguageSwitch value={language} onChange={setLanguage} />
        <ol className="space-y-2">{t.data?.map((item, i) => <li key={i} className="panel flex gap-3 text-sm leading-7"><span className="font-display font-bold text-primary">{i + 1}</span><BilingualText value={item} language={language} /></li>)}</ol>
        {t.data && <button className="btn btn-primary mt-3" disabled={saving} onClick={() => void save()}>{saving ? "သိမ်းနေသည်..." : "အကောင့်ထဲ သိမ်းရန်"}</button>}
      </Result>
    </div>
  );
}
