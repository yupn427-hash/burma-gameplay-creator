import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { generateCaption, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, localizeBilingual, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/captions")({
  head: () => seo("မြန်မာ Caption နှင့် Hashtag", "ဂိမ်းဗီဒီယိုအတွက် မြန်မာ Caption နှင့် Hashtag ဖန်တီးပါ"),
  component: Page,
});

const copy = async (s: string) => {
  try { await navigator.clipboard.writeText(s); toast.success("ကူးယူပြီးပါပြီ"); } catch { toast.error("ကူးယူ၍ မရပါ"); }
};

function Page() {
  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); setTone(({ funny: "funny", competitive: "hype", professional: "pro", friendly: "hype" } as const)[p.tone]); }, []);

  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("hype");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [saving, setSaving] = useState(false);
  const t = useTask(generateCaption);

  const save = async () => {
    if (!t.data) return;
    setSaving(true);
    try {
      const content = [
        "Caption များ:",
        ...t.data.captions.map((caption, index) => `${index + 1}. ${localizeBilingual(caption, language)}`),
        "",
        "Hashtags:",
        t.data.hashtags.join(" "),
      ].join("\n");
      await saveGeneratedResult("captions", topic, content);
      toast.success("Caption နှင့် Hashtag များကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="မြန်မာ Caption နှင့် Hashtag" desc="ဗီဒီယိုအကြောင်း တိုတိုရေးပြီး Caption ယူပါ။" />
      <div className="panel mb-5 space-y-3">
        <label className="block text-sm">{language === "en" ? "Video topic" : "ဗီဒီယို အကြောင်းအရာ"}
          <textarea className="field mt-1" rows={3} placeholder={language === "en" ? "e.g. a squad wipe with 4 eliminations" : "ဥပမာ - Squad wipe 4 kills"} value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); t.reset(); }} />
        <label className="block text-sm">{language === "en" ? "Tone" : "လေသံ"}
          <select className="field mt-1" value={tone} onChange={(e) => setTone(e.target.value)}>
            <option value="hype">{language === "en" ? "Energetic (Hype)" : "တက်ကြွ (Hype)"}</option><option value="funny">{language === "en" ? "Funny" : "ဟာသ"}</option><option value="pro">{language === "en" ? "Professional" : "ကျွမ်းကျင်"}</option>
          </select>
        </label>
        <RunButton status={t.status} label="Caption ဖန်တီးရန်" onClick={() => t.run(topic, tone, language)} />
      </div>
      <Result status={t.status} error={t.error} empty="Caption မရှိသေးပါ။">
        {t.data && (
          <>
            <LanguageSwitch value={language} onChange={setLanguage} />
            {t.data.captions.map((caption, index) => (
              <div key={index} className="panel flex items-start justify-between gap-3 text-sm">
                <BilingualText value={caption} language={language} />
                <button aria-label="ကူးရန်" className="btn btn-ghost p-2" onClick={() => copy(localizeBilingual(caption, language))}><Copy className="h-4 w-4" /></button>
              </div>
            ))}
            <div className="panel flex flex-wrap items-center gap-2">
              {t.data.hashtags.map((h) => <span key={h} className="rounded-full bg-secondary px-3 py-1 text-sm text-accent">{h}</span>)}
              <button className="btn btn-ghost ml-auto text-xs" onClick={() => copy(t.data!.hashtags.join(" "))}>Hashtag အားလုံး ကူးရန်</button>
            </div>
            <button className="btn btn-primary mt-3" disabled={saving} onClick={() => void save()}>{saving ? (language === "en" ? "Saving..." : "သိမ်းနေသည်...") : (language === "en" ? "Save to account" : "အကောင့်ထဲ သိမ်းရန်")}</button>
          </>
        )}
      </Result>
    </div>
  );
}
