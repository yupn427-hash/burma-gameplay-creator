import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { askEditing, saveGeneratedResult } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { LanguageSwitch, localizeBilingual, ReadableAnswer, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/editing")({
  head: () => seo("တည်းဖြတ်ရေး အကူ", "ဂိမ်းဗီဒီယို တည်းဖြတ်ခြင်းဆိုင်ရာ မေးခွန်းများ မေးပါ"),
  component: Page,
});

type Exchange = { question: string; answer: string };
const STORAGE_KEY = "burma-gameplay-editing-history-v1";
const quick = ["Hook ကောင်းကောင်း ဘယ်လိုလုပ်မလဲ?", "16:9 ဗီဒီယိုကို TikTok မှာ ဘယ်လိုတင်မလဲ?", "Transition ဘယ်လိုသုံးရမလဲ?"];

function Page() {\n  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); }, []);\n
  const [q, setQ] = useState("");
  const [history, setHistory] = useState<Exchange[]>([]);
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerQuestion, setAnswerQuestion] = useState("");
  const [saving, setSaving] = useState(false);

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
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const submit = async () => {
    if (!q.trim() || status === "loading") return;
    setStatus("loading");
    setError(null);
    setAnswer(null);
    try {
      const result = await askEditing(q.trim(), history, language);
      const next = [...history, { question: q.trim(), answer: result }].slice(-10);
      setHistory(next);
      setAnswer(result);
      setAnswerQuestion(q.trim());
      setQ("");
      setStatus("success");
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
      await saveGeneratedResult("editing", answerQuestion || "တည်းဖြတ်ရေး မေး/ဖြေ", `မေးခွန်း:\n${answerQuestion}\n\nအဖြေ:\n${answer}`);
      toast.success("တည်းဖြတ်ရေး အဖြေကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ");
    } finally {
      setSaving(false);
    }
  };

  const clearHistory = () => {
    setHistory([]);
    setAnswer(null);
    setStatus("idle");
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage may be unavailable */ }
  };

  return (
    <div>
      <PageHeader title="တည်းဖြတ်ရေး အကူ" desc="မေးခွန်းတွေကို အဆက်မပြတ်မေးနိုင်ပြီး ယခင်မေး/ဖြေတွေကို မှတ်သားကာ နောက်မေးခွန်းကို ပိုကိုက်ညီအောင် ဖြေပါမယ်။" />
      <div className="mb-3 flex flex-wrap gap-2">{quick.map((x) => <button key={x} className="btn btn-ghost text-xs" onClick={() => setQ(x)}>{x}</button>)}</div>
      <div className="panel mb-5 space-y-3">
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); setAnswer(null); setError(null); setStatus("idle"); }} />
        <textarea className="field" rows={3} placeholder="မေးခွန်း ရေးပါ... (ဥပမာ - အရင်ပြောတဲ့ Hook ကို CapCut မှာ ဘယ်လိုလုပ်ရမလဲ?)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <RunButton status={status} label="မေးရန်" onClick={submit} />
          <span className="text-xs text-muted-foreground">မှတ်တမ်း {history.length}/10 ခု</span>
          <button className="btn btn-ghost text-xs" disabled={history.length === 0 && !answer} onClick={clearHistory}>မှတ်တမ်းရှင်းရန်</button>
        </div>
        <p className="text-xs text-muted-foreground">မေး/ဖြေမှတ်တမ်းကို ဒီ browser ထဲမှာသာ အလိုအလျောက် သိမ်းထားသည်။ လိုအပ်သော အဖြေကို အကောင့်ထဲတွင် သီးခြားသိမ်းနိုင်သည်။</p>
      </div>
      <Result status={status} error={error} empty="အဖြေ မရှိသေးပါ။">
        {answer && <><div className="panel"><ReadableAnswer value={answer} language={language} /></div><button className="btn btn-primary mt-3" disabled={saving} onClick={() => void saveAnswer()}>{saving ? "သိမ်းနေသည်..." : "အကောင့်ထဲ သိမ်းရန်"}</button></>}
      </Result>
      {history.length > 0 && (
        <section className="mt-6 space-y-3">
          <h2 className="font-semibold">ယခင် မေး/ဖြေမှတ်တမ်း</h2>
          {history.slice().reverse().map((item, index) => (
            <div key={history.length - index} className="panel space-y-2 text-sm">
              <p className="font-medium">မေးခွန်း: {item.question}</p>
              <p className="whitespace-pre-wrap text-muted-foreground leading-7">{localizeBilingual(item.answer, language)}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
