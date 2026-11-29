import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { generateIdeas, saveIdeas } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, localizeBilingual, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/ideas")({
  head: () => seo("Gaming Content အိုင်ဒီယာ", "သင့်ဂိမ်းအတွက် TikTok ဗီဒီယို အိုင်ဒီယာများ ရယူပါ"),
  component: Page,
});

function Page() {
  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); setGame(p.game); }, []);

  const [game, setGame] = useState("");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const t = useTask(generateIdeas);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const ideas = (t.data ?? []).map((idea) => localizeBilingual(idea, language));
      const n = await saveIdeas(game, ideas);
      toast.success(`အိုင်ဒီယာ ${n} ခု သိမ်းပြီးပါပြီ`);
    }
    catch (e) { toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
    finally { setSaving(false); }
  };
  return (
    <div>
      <PageHeader title="Gaming Content အိုင်ဒီယာ" desc="ကစားနေတဲ့ ဂိမ်းအမည် ရေးပြီး ဗီဒီယို အိုင်ဒီယာ ယူပါ။" />
      <div className="panel mb-5 flex flex-col gap-3 sm:flex-row">
        <input className="field" placeholder={language === "en" ? "e.g. Mobile Legends" : "ဥပမာ - Mobile Legends"} value={game} onChange={(e) => setGame(e.target.value)} />
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); t.reset(); }} />
        <RunButton status={t.status} label="အိုင်ဒီယာ ယူရန်" onClick={() => t.run(game, language)} />
      </div>
      <Result status={t.status} error={t.error} empty={language === "en" ? "No ideas yet. Enter a game name to begin." : "အိုင်ဒီယာ မရှိသေးပါ။ ဂိမ်းအမည် ထည့်ပါ။"}>
        <LanguageSwitch value={language} onChange={setLanguage} />
        <div className="grid gap-3 md:grid-cols-2">{t.data?.map((idea, index) => (
          <div key={index} className="panel text-sm leading-7">
            <span className="mb-1 block text-xs font-semibold text-primary">💡 Idea {index + 1}</span>
            <BilingualText value={idea} language={language} />
          </div>
        ))}</div>
        <button className="btn btn-primary mt-4" disabled={saving} onClick={save}>{saving ? (language === "en" ? "Saving..." : "သိမ်းနေသည်...") : (language === "en" ? "Save to account" : "အကောင့်ထဲ သိမ်းရန်")}</button>
      </Result>
    </div>
  );
}
