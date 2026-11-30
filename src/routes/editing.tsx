import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Check, Clipboard, Clock3, Film, History as HistoryIcon, Sparkles, Wand2, MonitorPlay, Smartphone, Users, Globe2, Clapperboard, Play, BookOpen, ListChecks, Timer, Captions, AudioLines, Download, ShieldCheck, Lightbulb } from "lucide-react";
import { toast } from "sonner";
import { askEditing, saveGeneratedResult } from "@/lib/services";
import { useCancelableAction } from "@/lib/use-task";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { LanguageSwitch, ReadableAnswer, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/editing")({
  head: () => seo("တည်းဖြတ်ရေး အကူ", "Gaming video များအတွက် AI editing workflow၊ timeline၊ hook၊ subtitle နှင့် audio အကြံပြုချက်များ"),
  component: Page,
});

type Exchange = { question: string; answer: string };
const STORAGE_KEY = "burma-gameplay-editing-history-v1";
const PENDING_KEY = "burma-gameplay-editing-pending-v1";
const editingApps = [
  { value: "CapCut", detail: "လွယ်ကူမြန်ဆန်", icon: Smartphone },
  { value: "VN Video Editor", detail: "Mobile editing", icon: Film },
  { value: "Adobe Premiere Pro", detail: "Professional", icon: Clapperboard },
  { value: "DaVinci Resolve", detail: "Color & editing", icon: MonitorPlay },
  { value: "အခြား / မသတ်မှတ်ရသေး", detail: "Other app", icon: Globe2 },
];
const publishingPlatforms = [
  { value: "TikTok", detail: "Short vertical video", icon: Smartphone },
  { value: "YouTube Shorts", detail: "Short-form video", icon: Play },
  { value: "YouTube Gaming", detail: "Long-form gaming", icon: MonitorPlay },
  { value: "Facebook Reels", detail: "Social video", icon: Users },
  { value: "အခြား", detail: "Other platform", icon: Globe2 },
];
const videoStyles = [
  { value: "Gameplay Highlight", detail: "အကောင်းဆုံးအခိုက်အတန့်များ", icon: Sparkles },
  { value: "Funny Moments", detail: "ရယ်စရာအခန်းများ", icon: Play },
  { value: "Tutorial / Tips", detail: "သင်ခန်းစာနှင့် နည်းလမ်းများ", icon: Wand2 },
  { value: "Match Recap", detail: "ပွဲအကျဉ်းချုပ်", icon: Clock3 },
  { value: "Live Stream Clip", detail: "Live မှ ဖြတ်ထုတ်ထားသော Clip", icon: MonitorPlay },
  { value: "Montage", detail: "အခန်းများကို ဆက်စပ်တင်ဆက်မှု", icon: Clapperboard },
];
const videoRatios = [
  { value: "16:9 Landscape", ratio: "16 / 9", detail: "YouTube ပုံမှန်ဗီဒီယို" },
  { value: "9:16 Portrait", ratio: "9 / 16", detail: "TikTok / Shorts / Reels" },
  { value: "1:1 Square", ratio: "1 / 1", detail: "Square Feed Post" },
  { value: "မသိ / မသတ်မှတ်ရသေး", ratio: "auto", detail: "မူရင်းအချိုးကို စစ်ဆေးရန်" },
];
const quick = [
  "ပထမ ၃ စက္ကန့်အတွက် စိတ်ဝင်စားဖွယ် Hook ၅ မျိုး ရေးပေးပါ။",
  "Gameplay Highlight ကို အစမှအဆုံး Timeline အဖြစ် စီစဉ်ပေးပါ။",
  "မြန်မာစာ Subtitle နဲ့ အသံဖတ်စာသား ပြင်ဆင်ပေးပါ။",
  "16:9 Gameplay ကို TikTok အတွက် မဖြတ်တောက်ဘဲ တင်ဆက်နည်း ပြောပြပါ။",
  "အသံ၊ ဂိမ်းသံနဲ့ နောက်ခံတေးဂီတကို ညှိနည်း ပြောပြပါ။",
  "ဗီဒီယိုကို ပိုမိုရှင်းလင်းပြီး ကြည့်ရှုရလွယ်အောင် ပြင်ဆင်ပေးပါ။",
];

function EditingPlanView({ value, language }: { value: string; language: ResultLanguage }) {
  const content = value.trim();
  const lines = content.split(/\r?\n/);
  const sections: { title: string; lines: string[] }[] = [];
  const intro: string[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const heading = line.match(/^#{1,3}\s+(.+)$/) || line.match(/^([^:：]{2,48})[:：]$/);
    if (heading) {
      if (current) sections.push(current);
      current = { title: heading[1].replace(/\*\*/g, ""), lines: [] };
    } else if (current) current.lines.push(raw);
    else intro.push(raw);
  }
  if (current) sections.push(current);
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
      : part
  );
  const sectionIcon = (title: string) => {
    const t = title.toLowerCase();
    if (/timeline|အချိန်|duration|အစီအစဉ်/.test(t)) return Timer;
    if (/subtitle|caption|စာတန်း/.test(t)) return Captions;
    if (/audio|အသံ|music/.test(t)) return AudioLines;
    if (/export|ထုတ်ယူ/.test(t)) return Download;
    if (/check|စစ်ဆေး|quality|qc/.test(t)) return ShieldCheck;
    if (/hook|idea|ဥပမာ|စာသား/.test(t)) return Lightbulb;
    if (/step|လုပ်ဆောင်|workflow|အဆင့်/.test(t)) return ListChecks;
    return BookOpen;
  };
  const renderLines = (items: string[]) => {
    const output: React.ReactNode[] = [];
    let list: { kind: "number" | "bullet"; text: string }[] = [];
    const flush = () => {
      if (!list.length) return;
      const numbered = list[0].kind === "number";
      output.push(numbered
        ? <ol key={output.length} className="space-y-2">{list.map((item, i) => <li key={i} className="flex gap-3 rounded-lg border border-border/80 bg-background/60 p-3 text-sm leading-6"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">{i + 1}</span><span>{inline(item.text)}</span></li>)}</ol>
        : <ul key={output.length} className="grid gap-2 sm:grid-cols-2">{list.map((item, i) => <li key={i} className="flex gap-2 rounded-lg bg-muted/40 p-3 text-sm leading-6"><span className="mt-0.5 text-primary">•</span><span>{inline(item.text)}</span></li>)}</ul>);
      list = [];
    };
    for (let i = 0; i < items.length; i++) {
      const line = items[i].trim();
      if (!line) { flush(); continue; }
      if (/^\|.*\|$/.test(line) && items[i + 1]?.trim().startsWith("|")) {
        flush();
        const tableLines = [line];
        while (i + 1 < items.length && items[i + 1].trim().startsWith("|")) tableLines.push(items[++i].trim());
        const rows = tableLines.filter((row, ri) => !(ri === 1 && /^\|[\s:|-]+\|$/.test(row))).map(row => row.split("|").slice(1, -1).map(cell => cell.trim()));
        if (rows.length) output.push(<div key={output.length} className="overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[420px] text-left text-sm"><tbody>{rows.map((row, ri) => <tr key={ri} className={ri === 0 ? "bg-primary/10 font-semibold" : "border-t border-border"}>{row.map((cell, ci) => ri === 0 ? <th key={ci} className="px-3 py-2">{inline(cell)}</th> : <td key={ci} className="px-3 py-2 leading-6">{inline(cell)}</td>)}</tr>)}</tbody></table></div>);
        continue;
      }
      const number = line.match(/^\d+[.)]\s+(.+)$/);
      const bullet = line.match(/^[-•*]\s+(.+)$/);
      if (number || bullet) { list.push({ kind: number ? "number" : "bullet", text: (number || bullet)![1] }); continue; }
      flush();
      if (/^>\s?/.test(line)) output.push(<p key={output.length} className="rounded-lg border-l-2 border-primary bg-primary/5 px-3 py-2 text-sm leading-6">{inline(line.replace(/^>\s?/, ""))}</p>);
      else output.push(<div key={output.length} className="rounded-xl border border-border/80 bg-background/60 p-3 text-sm leading-7 sm:p-4">{inline(line)}</div>);
    }
    flush();
    return output;
  };
  return <div className="space-y-4">
    <div className="overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card">
      <div className="flex items-center gap-2 border-b border-primary/15 px-4 py-3 text-xs font-bold uppercase tracking-[.16em] text-primary"><Sparkles className="h-4 w-4" /> {language === "en" ? "AI EDITING GUIDE" : "AI တည်းဖြတ်ရေး လမ်းညွှန်"}</div>
      <div className="space-y-2 p-4 sm:p-5">{renderLines(intro)}</div>
    </div>
    {sections.map((section, index) => {
      const Icon = sectionIcon(section.title);
      return <section key={index} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex items-center gap-3 border-b border-border bg-muted/30 px-4 py-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span><h3 className="font-display text-sm font-bold sm:text-base">{section.title}</h3></div>
        <div className="space-y-3 p-4 sm:p-5">{renderLines(section.lines)}</div>
      </section>;
    })}
  </div>;
}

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
  const [copied, setCopied] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const saveAction = useCancelableAction(saveGeneratedResult);
  const requestId = useRef(0);
  const requestController = useRef<AbortController | null>(null);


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
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(PENDING_KEY);
      if (!raw) return;
      const pending = JSON.parse(raw) as { brief: string; question: string; history: Exchange[]; language: ResultLanguage };
      if (!pending.brief || !pending.question || !Array.isArray(pending.history)) return;
      const id = ++requestId.current;
      const controller = new AbortController();
      requestController.current = controller;
      setStatus("loading");
      setError(null);
      void askEditing(pending.brief, pending.history, pending.language, controller.signal).then((result) => {
        if (id !== requestId.current) return;
        const next = [...pending.history, { question: pending.question, answer: result }].slice(-10);
        setHistory(next); setAnswer(result); setAnswerQuestion(pending.brief); setStatus("success");
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage may be unavailable */ }
      }).catch((e) => {
        if (id !== requestId.current) return;
        setError(e instanceof Error ? e.message : "အမှားတစ်ခု ဖြစ်ပွားခဲ့သည်");
        setStatus("error");
      }).finally(() => {
        if (requestController.current === controller) {
          requestController.current = null;
          try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore storage errors */ }
        }
      });
    } catch {
      try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore storage errors */ }
    }
  }, []);

  const submit = async () => {
    if (!q.trim() || status === "loading") return;
    const userQuestion = q.trim();
    const brief = [
      "Editing project context:",
      `Editing app: ${app} (if a menu differs by version, explain that instead of guessing).`,
      `Destination: ${destination}.`,
      `Content style: ${style}.`,
      `Source footage: ${footage}. Preserve the original aspect ratio; do not crop or stretch automatically.`,
      `Target duration: ${duration}.`,
      `Creator request: ${userQuestion}`,
      "Please tailor the answer to this project context. If a setting depends on app version or device, say so. For a timeline request, give ordered segments with approximate durations that add up to the target length. For a hook/caption request, give usable examples. Never claim you inspected or edited the actual video file."
    ].join("\n");
    const id = ++requestId.current;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setStatus("loading"); setError(null); setAnswer(null);
    try {
      window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ brief, question: userQuestion, history, language }));
    } catch { /* Refresh recovery is best-effort when storage is unavailable. */ }
    try {
      const result = await askEditing(brief, history, language, controller.signal);
      if (id !== requestId.current) return;
      const next = [...history, { question: userQuestion, answer: result }].slice(-10);
      setHistory(next); setAnswer(result); setAnswerQuestion(brief); setQ(""); setStatus("success");
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage may be unavailable */ }
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e instanceof Error ? e.message : "အမှားတစ်ခု ဖြစ်ပွားခဲ့သည်");
      setStatus("error");
    } finally {
      if (requestController.current === controller) requestController.current = null;
      if (id === requestId.current) {
        try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore storage errors */ }
      }
    }
  };

  const cancelRequest = () => {
    requestId.current += 1;
    requestController.current?.abort();
    requestController.current = null;
    setStatus("idle");
    setError(null);
    try { window.sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore storage errors */ }
  };

  useEffect(() => () => { requestId.current += 1; requestController.current?.abort(); }, []);

  const copyAnswer = async () => {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      toast.success(language === "en" ? "Answer copied" : "အဖြေကို ကူးယူပြီးပါပြီ");
    } catch {
      toast.error(language === "en" ? "Could not copy the answer" : "ကူးယူ၍ မရပါ။");
    }
  };

  const saveAnswer = async () => {
    if (!answer) return;
    setSaving(true);
    try {
      await saveAction.run("editing", answerQuestion || "တည်းဖြတ်ရေး မေး/ဖြေ", `Project context and question:\n${answerQuestion}\n\nAnswer:\n${answer}`);
      toast.success("တည်းဖြတ်ရေး အဖြေကို အကောင့်ထဲ သိမ်းပြီးပါပြီ");
    } catch (e) { if (e instanceof Error && e.name === "AbortError") return; toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
    finally { setSaving(false); }
  };

  const clearHistory = () => {
    setHistory([]); setAnswer(null); setStatus("idle"); setError(null);
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage may be unavailable */ }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="တည်းဖြတ်ရေး အကူ" desc="Gaming Video အတွက် Hook၊ Timeline၊ Subtitle၊ Audio နဲ့ Export Workflow ကို သင့် Editing App နှင့် Video ပုံစံအလိုက် အကြံပြုပေးမည့် AI နည်းပြ။" />

      <section className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[.09] via-card to-card p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{language === "en" ? "Editing Project Details" : "Editing Project အချက်အလက်"}</h2>
          <span className="text-xs text-muted-foreground">{language === "en" ? "For more relevant recommendations" : "အကြံပြုချက် ပိုကိုက်ညီစေရန်"}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-semibold">{language === "en" ? "Editing App" : "အသုံးပြုမည့် Editing App"}</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {editingApps.map((item) => {
                const Icon = item.icon;
                const selected = app === item.value;
                return <button key={item.value} type="button" aria-pressed={selected} onClick={() => setApp(item.value)} className={`group flex min-h-[88px] min-w-0 flex-col items-start justify-between rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${selected ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30" : "border-border bg-background/70 hover:border-primary/50 hover:bg-secondary/70"}`}>
                  <span className={`grid h-8 w-8 place-items-center rounded-lg ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground group-hover:text-foreground"}`}><Icon className="h-4 w-4" /></span>
                  <span className="mt-2 min-w-0"><span className="block truncate text-xs font-semibold">{item.value}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{item.detail}</span></span>
                </button>;
              })}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-semibold">{language === "en" ? "Publishing Platform" : "တင်မည့် Platform"}</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {publishingPlatforms.map((item) => {
                const Icon = item.icon;
                const selected = destination === item.value;
                return <button key={item.value} type="button" aria-pressed={selected} onClick={() => setDestination(item.value)} className={`group flex min-h-[88px] min-w-0 flex-col items-start justify-between rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${selected ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30" : "border-border bg-background/70 hover:border-primary/50 hover:bg-secondary/70"}`}>
                  <span className={`grid h-8 w-8 place-items-center rounded-lg ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground group-hover:text-foreground"}`}><Icon className="h-4 w-4" /></span>
                  <span className="mt-2 min-w-0"><span className="block truncate text-xs font-semibold">{item.value}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{item.detail}</span></span>
                </button>;
              })}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-semibold">{language === "en" ? "Video Style" : "Video ပုံစံ"}</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {videoStyles.map((item) => {
                const Icon = item.icon;
                const selected = style === item.value;
                return <button key={item.value} type="button" aria-pressed={selected} onClick={() => setStyle(item.value)} className={`group flex min-h-[76px] min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${selected ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30" : "border-border bg-background/70 hover:border-primary/50 hover:bg-secondary/70"}`}>
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground group-hover:text-foreground"}`}><Icon className="h-4 w-4" /></span>
                  <span className="min-w-0"><span className="block truncate text-xs font-semibold">{item.value}</span><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{item.detail}</span></span>
                </button>;
              })}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-semibold">{language === "en" ? "Source Video Aspect Ratio" : "မူရင်းဗီဒီယို အချိုး"}</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {videoRatios.map((item) => {
                const selected = footage === item.value;
                return <button key={item.value} type="button" aria-pressed={selected} onClick={() => setFootage(item.value)} className={`flex min-h-[112px] min-w-0 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${selected ? "border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30" : "border-border bg-background/70 hover:border-primary/50 hover:bg-secondary/70"}`}>
                  <span className="flex h-12 w-16 items-center justify-center">
                    {item.ratio === "auto" ? <span className={`grid h-9 w-9 place-items-center rounded-lg ${selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}><Film className="h-4 w-4" /></span> : <span className={`block max-h-11 rounded-[3px] border-2 ${selected ? "border-primary bg-primary/15" : "border-muted-foreground/70 bg-secondary"}`} style={{ aspectRatio: item.ratio, width: item.ratio === "9 / 16" ? "24px" : item.ratio === "1 / 1" ? "40px" : "64px", height: item.ratio === "9 / 16" ? "42px" : item.ratio === "1 / 1" ? "40px" : "36px" }} />}
                  </span>
                  <span className="block text-xs font-bold">{item.value}</span>
                  <span className="block text-[10px] leading-4 text-muted-foreground">{item.detail}</span>
                </button>;
              })}
            </div>
            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{language === "en" ? "Choose the actual source video ratio. For another publishing format, ask for a separate non-destructive layout rather than stretching or cropping the original." : "သင့်မူရင်းဗီဒီယိုရဲ့ အချိုးကို ရွေးပါ။ တခြား Platform အတွက် ပြောင်းတင်လိုပါက မူရင်းကို မဖြတ်တောက်၊ မဆွဲဆန့်ဘဲ သီးခြား Layout ပြုလုပ်ရန် အကြံပြုချက်ရယူနိုင်ပါတယ်။"}</p>
          </div>
          <div className="sm:col-span-2"><label htmlFor="editing-duration" className="mb-1 block text-sm font-medium">{language === "en" ? "Target Video Duration" : "လိုချင်သည့် Video ကြာချိန်"}</label><select id="editing-duration" className="field" value={duration} onChange={(e) => setDuration(e.target.value)}><option>15-30 စက္ကန့်</option><option>30-60 စက္ကန့်</option><option>1-3 မိနစ်</option><option>3-5 မိနစ်</option><option>အရှည်မသတ်မှတ်ရသေး</option></select></div>
        </div>
        <div className="flex items-start gap-2 rounded-lg bg-secondary/70 px-3 py-2 text-xs leading-5 text-muted-foreground"><Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>{language === "en" ? "Your original video is not changed. Advice is based on the project settings above." : "မူရင်းဗီဒီယိုကို ပြောင်းလဲမည်မဟုတ်ပါ။ အကြံပြုချက်များသည် အပေါ်က Project Setting များအပေါ် အခြေခံပါမည်။"}</span></div>
      </section>

      <section className="panel space-y-3">
        <h2 className="font-semibold">{language === "en" ? "Quick Start" : "အမြန်စတင်ရန်"}</h2>
        <div className="flex flex-wrap gap-2">{quick.map((item) => <button type="button" key={item} className="btn btn-ghost text-xs" onClick={() => setQ(item)}>{item}</button>)}</div>
        <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); setAnswer(null); setError(null); setStatus("idle"); }} />
        <label htmlFor="editing-question" className="block text-sm font-medium">{language === "en" ? "What would you like to edit?" : "ဘာကို တည်းဖြတ်ချင်ပါသလဲ?"}</label>
        <div className="relative"><textarea id="editing-question" className="field min-h-32 resize-y pr-16" rows={4} maxLength={3000} placeholder={language === "en" ? "Example: Plan a 45-second PUBG clutch highlight with a strong opening hook and a clear timeline..." : "ဥပမာ - PUBG clutch gameplay ကို Hook ကောင်းကောင်းနဲ့ ၄၅ စက္ကန့်စာ Timeline စီစဉ်ပေးပါ။"} value={q} onChange={(e) => setQ(e.target.value)} /><span className="pointer-events-none absolute bottom-3 right-3 text-[10px] tabular-nums text-muted-foreground">{q.length}/3000</span></div>
        <div className="flex flex-wrap items-center gap-3">
          <RunButton status={status} label="Editing အကြံပြုချက် ရယူရန်" disabled={!q.trim()} onClick={submit} onCancel={cancelRequest} />
          <span className="text-xs text-muted-foreground">မှတ်တမ်း {history.length}/10 ခု</span>
          <button type="button" className="btn btn-ghost text-xs" disabled={history.length === 0 && !answer} onClick={clearHistory}>မှတ်တမ်းရှင်းရန်</button>
        </div>
        <p className="text-xs text-muted-foreground">မေး/ဖြေမှတ်တမ်းကို ဒီ Browser ထဲမှာသာ သိမ်းထားသည်။ အဖြေကို အကောင့်ထဲ သီးခြားသိမ်းနိုင်သည်။</p>
      </section>

      <Result status={status} error={error} onCancel={cancelRequest} empty={language === "en" ? "No answer yet. Choose your editing app and ask a question." : "အဖြေ မရှိသေးပါ။ Editing App နဲ့ လုပ်ချင်တာကို ရွေးပြီး မေးပါ။"}>
        {answer && <><div className="panel border-primary/20"><div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3"><div className="flex items-center gap-2"><div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary"><Sparkles className="h-4 w-4" /></div><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">AI EDITING PLAN</p><p className="text-xs text-muted-foreground">{language === "en" ? "Prepared for your project" : "သင့် Project အတွက် ပြင်ဆင်ထားသည်"}</p></div></div><button type="button" className="btn btn-ghost px-3 py-2 text-xs" onClick={() => void copyAnswer()}>{copied ? <Check className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}{copied ? (language === "en" ? "Copied" : "ကူးယူပြီး") : (language === "en" ? "Copy answer" : "အဖြေကူးယူရန်")}</button></div><EditingPlanView value={answer} language={language} /></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn btn-primary" disabled={saving || saveAction.loading} onClick={() => void saveAnswer()}>{saving || saveAction.loading ? "သိမ်းနေသည်..." : "အကောင့်ထဲ သိမ်းရန်"}</button>{saveAction.loading && <button type="button" className="btn btn-ghost" onClick={() => { saveAction.cancel(); setSaving(false); }}>သိမ်းမှုရပ်ရန်</button>}</div></>}
      </Result>

      {history.length > 0 && <section className="panel space-y-3"><button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={showHistory} onClick={() => setShowHistory((value) => !value)}><span className="flex items-center gap-2"><HistoryIcon className="h-4 w-4 text-primary" /><span className="font-semibold">{language === "en" ? "Recent editing sessions" : "ယခင် Editing မှတ်တမ်း"}</span><span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">{history.length}</span></span><span className="text-xs font-medium text-primary">{showHistory ? (language === "en" ? "Hide" : "ဖျောက်ရန်") : (language === "en" ? "Show history" : "မှတ်တမ်းကြည့်ရန်")}</span></button>{showHistory && <><div className="space-y-2">{history.slice().reverse().map((item, index) => <details key={history.length - index} className="group rounded-lg border border-border bg-background/50 p-3"><summary className="cursor-pointer list-none text-sm font-medium">{item.question.replace(/^Editing project context:[\s\S]*?Creator request: /, "").slice(0, 110)}<span className="ml-2 text-xs text-primary group-open:hidden">{language === "en" ? "View" : "ဖွင့်ရန်"}</span></summary><div className="mt-3 border-t border-border pt-3"><EditingPlanView value={item.answer} language={language} /></div></details>)}</div><button type="button" className="btn btn-ghost text-xs text-destructive" onClick={clearHistory}>{language === "en" ? "Clear all history" : "မှတ်တမ်းအားလုံး ရှင်းရန်"}</button></>}</section>}
    </div>
  );
}
