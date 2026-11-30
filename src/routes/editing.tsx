import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { askEditing, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { LanguageSwitch, localizeBilingual, ReadableAnswer, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/editing")({
  head: () => seo("တည်းဖြတ်ရေး အကူ", "Gaming video များအတွက် AI editing workflow၊ timeline၊ hook၊ subtitle နှင့် audio အကြံပြုချက်များ"),
  component: Page,
});

type Exchange = { question: string; answer: string };
const STORAGE_KEY = "burma-gameplay-editing-history-v1";
const quick = [
  "ပထမ ၃ စက္ကန့်အတွက် စိတ်ဝင်စားဖွယ် Hook ၅ မျိုး ရေးပေးပါ။",
  "Gameplay Highlight ကို အစမှအဆုံး Timeline အဖြစ် စီစဉ်ပေးပါ။",
  "မြန်မာစာ Subtitle နဲ့ အသံဖတ်စာသား ပြင်ဆင်ပေးပါ။",
  "16:9 Gameplay ကို TikTok အတွက် မဖြတ်တောက်ဘဲ တင်ဆက်နည်း ပြောပြပါ။",
  "အသံ၊ ဂိမ်းသံနဲ့ နောက်ခံတေးဂီတကို ညှိနည်း ပြောပြပါ။",
  "ဗီဒီယိုကို ပိုမိုရှင်းလင်းပြီး ကြည့်ရှုရလွယ်အောင် ပြင်ဆင်ပေးပါ။",
];

function Page() {
  const [q, setQ] = useState("");
  const [history, setHistory] = useState<Exchange[]>([]);
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [app, setApp] = useState("CapCut");
  const [destination, setDestination] = useState("TikTok");
  const [style, setStyle] = useState("Gameplay Highlight");
  const [footage, setFootage] = useState("16:9 Landscape");
  const [duration, setDuration] = useState("30-60 စက္ကန့်");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerQuestion, setAnswerQuestion] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed.filter((x): x is Exchange =>
          x && typeof x.question === "string" && typeof x.answer === "string"
        ).slice(-10));
      }
    } catch {
      try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage may be unavailable */ }
    }
  }, []);

  const submit = async () => {
    if (!q.trim() || status === "loading") return;
    const brief = [
      "Editing project context:",
      `Editing app: ${app} (if a menu differs by version, explain that instead of guessing).`,
      `Destination: ${destination}.`,
      `Content style: ${style}.`,
      `Source footage: ${footage}. Preserve the original aspect ratio; do not crop or stretch automatically.`,
      `Target duration: ${duration}.`,
      `Creator request: ${q.trim()}`,
      "Please tailor the answer to this project context. If a setting depends on app version or device, say so. For a timeline request, give ordered segments with approximate durations that add up to the target length. For a hook/caption request, give usable examples. Never claim you inspected or edited the actual video file."
    ].join("\n");
    setStatus("loading"); setError(null); setAnswer(null);
    try {
      const result = await askEditing(brief, history, language);
      const next = [...history, { question: brief, answer: result }].slice(-10);
      setHistory(next); setAnswer(result); setAnswerQuestion(brief); setQ(""); setStatus("success");
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage may be unavailable */ }
    } catch (e) {
      setError(e instanceof Error ? e.message : "အမှားတစ်ခု ဖြစ်ပွားခဲ့သည်");
      setStatus("error");
    }
  };

  const saveAnswer = async () => {
    if (!answer) return;
    setSaving(true);
    try {
      await saveGeneratedResult("editing", answerQuestion || "တည်းဖြတ်ရေး မေး/ဖြေ", `Project context and question:\n${answerQuestion}\n\nAnswer:\n${answer}`);
      toast.success("တည်းဖြတ်ရေး အဖြေကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) { toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
    finally { setSaving(false); }
  };

  const clearHistory = () => {
    setHistory([]); setAnswer(null); setStatus("idle"); setError(null);
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage may be unavailable */ }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="တည်းဖြတ်ရေး အကူ" desc="Gaming Video အတွက် Hook၊ Timeline၊ Subtitle၊ Audio နဲ့ Export Workflow ကို သင့် Editing App နှင့် Video ပုံစံအလိုက် အကြံပြုပေးမည့် AI နည်းပြ။" />

      <section className="panel space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{language === "en" ? "Editing Project Details" : "Editing Project အချက်အလက်"}</h2>
          <span className="text-xs text-muted-foreground">{language === "en" ? "For more relevant recommendations" : "အကြံပြုချက် ပိုကိုက်ညီစေရန်"}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="editing-app" className="mb-1 block text-sm font-medium">{language === "en" ? "Editing App" : "အသုံးပြုမည့် App"}</label><select id="editing-app" className="field" value={app} onChange={(e) => setApp(e.target.value)}><option>CapCut</option><option>VN Video Editor</option><option>Adobe Premiere Pro</option><option>DaVinci Resolve</option><option>အခြား / မသတ်မှတ်ရသေး</option></select></div>
          <div><label htmlFor="editing-destination" className="mb-1 block text-sm font-medium">{language === "en" ? "Publishing Platform" : "တင်မည့် Platform"}</label><select id="editing-destination" className="field" value={destination} onChange={(e) => setDestination(e.target.value)}><option>TikTok</option><option>YouTube Shorts</option><option>YouTube Gaming</option><option>Facebook Reels</option><option>အခြား</option></select></div>
          <div><label htmlFor="editing-style" className="mb-1 block text-sm font-medium">{language === "en" ? "Video Style" : "Video ပုံစံ"}</label><select id="editing-style" className="field" value={style} onChange={(e) => setStyle(e.target.value)}><option>Gameplay Highlight</option><option>Funny Moments</option><option>Tutorial / Tips</option><option>Match Recap</option><option>Live Stream Clip</option><option>Montage</option></select></div>
          <div><label htmlFor="editing-footage" className="mb-1 block text-sm font-medium">{language === "en" ? "Source Video Aspect Ratio" : "မူရင်းဗီဒီယို အချိုး"}</label><select id="editing-footage" className="field" value={footage} onChange={(e) => setFootage(e.target.value)}><option>16:9 Landscape</option><option>9:16 Portrait</option><option>1:1 Square</option><option>မသိ / မသတ်မှတ်ရသေး</option></select></div>
          <div className="sm:col-span-2"><label htmlFor="editing-duration" className="mb-1 block text-sm font-medium">{language === "en" ? "Target Video Duration" : "လိုချင်သည့် Video ကြာချိန်"}</label><select id="editing-duration" className="field" value={duration} onChange={(e) => setDuration(e.target.value)}><option>15-30 စက္ကန့်</option><option>30-60 စက္ကန့်</option><option>1-3 မိနစ်</option><option>3-5 မိနစ်</option><option>အရှည်မသတ်မှတ်ရသေး</option></select></div>
        </div>
        <p className="text-xs text-muted-foreground">မူရင်း 16:9 Gameplay ကို မဖြတ်တောက်ဘဲ ထိန်းသိမ်းရန် ဦးစားပေးထားသည်။ Platform အတွက် အခြားအချိုးလိုအပ်ပါက မူရင်းဖိုင်ကို မပြောင်းဘဲ သီးခြား Copy ဖြင့် ပြင်ဆင်ရန် အကြံပြုပါမည်။</p>
      </section>

      <section className="panel space-y-3">
        <h2 className="font-semibold">{language === "en" ? "Quick Start" : "အမြန်စတင်ရန်"}</h2>
        <div className="flex flex-wrap gap-2">{quick.map((item) => <button type="button" key={item} className="btn btn-ghost text-xs" onClick={() => setQ(item)}>{item}</button>)}</div>
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); setAnswer(null); setError(null); setStatus("idle"); }} />
        <label htmlFor="editing-question" className="block text-sm font-medium">{language === "en" ? "What would you like to edit?" : "ဘာကို တည်းဖြတ်ချင်ပါသလဲ?"}</label>
        <textarea id="editing-question" className="field" rows={4} maxLength={3000} placeholder="ဥပမာ - PUBG clutch gameplay ကို စစချင်း Hook ကောင်းကောင်းနဲ့ ၄၅ စက္ကန့်စာ Timeline စီစဉ်ပေးပါ။" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <RunButton status={status} label="Editing အကြံပြုချက် ရယူရန်" disabled={!q.trim()} onClick={submit} />
          <span className="text-xs text-muted-foreground">မှတ်တမ်း {history.length}/10 ခု</span>
          <button type="button" className="btn btn-ghost text-xs" disabled={history.length === 0 && !answer} onClick={clearHistory}>မှတ်တမ်းရှင်းရန်</button>
        </div>
        <p className="text-xs text-muted-foreground">မေး/ဖြေမှတ်တမ်းကို ဒီ Browser ထဲမှာသာ သိမ်းထားသည်။ အဖြေကို အကောင့်ထဲ သီးခြားသိမ်းနိုင်သည်။</p>
      </section>

      <Result status={status} error={error} empty={language === "en" ? "No answer yet. Choose your editing app and ask a question." : "အဖြေ မရှိသေးပါ။ Editing App နဲ့ လုပ်ချင်တာကို ရွေးပြီး မေးပါ။"}>
        {answer && <><div className="panel"><ReadableAnswer value={answer} language={language} /></div><button type="button" className="btn btn-primary mt-3" disabled={saving} onClick={() => void saveAnswer()}>{saving ? "သိမ်းနေသည်..." : "သိမ်းရန်"}</button></>}
      </Result>

      {history.length > 0 && <section className="space-y-3"><h2 className="font-semibold">ယခင် မေး/ဖြေမှတ်တမ်း</h2>{history.slice().reverse().map((item, index) => <div key={history.length - index} className="panel space-y-2 text-sm"><p className="font-medium">မေးခွန်း: {item.question.replace(/^Editing project context:[\s\S]*?Creator request: /, "")}</p><p className="whitespace-pre-wrap text-muted-foreground leading-7">{localizeBilingual(item.answer, language)}</p></div>)}</section>}
    </div>
  );
}
