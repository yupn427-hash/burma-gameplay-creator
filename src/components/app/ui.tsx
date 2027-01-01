import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, AlertTriangle, Inbox, Upload, FlaskConical, Film } from "lucide-react";
import { NeonLoading } from "./NeonLoading";
export { NeonLoading } from "./NeonLoading";
import type { TaskStatus } from "@/lib/use-task";
import { getCreatorPreferences, setPreferredLanguage } from "@/lib/creator-preferences";

export type ResultLanguage = "my" | "en";

export function useUiLanguage(): ResultLanguage {
  const [language, setLanguage] = useState<ResultLanguage>("my");
  useEffect(() => {
    const sync = () => setLanguage(getCreatorPreferences().language);
    sync();
    window.addEventListener("bgc-language-change", sync);
    window.addEventListener("bgc:preferences-updated", sync);
    return () => {
      window.removeEventListener("bgc-language-change", sync);
      window.removeEventListener("bgc:preferences-updated", sync);
    };
  }, []);
  return language;
}

export function localizeBilingual(value: string, language: ResultLanguage) {
  const match = value.match(/English:\s*([\s\S]*?)\s*မြန်မာဘာသာ:\s*([\s\S]*)/i);
  if (!match) return value;
  return (language === "my" ? match[2] : match[1]).trim();
}

export function LanguageSwitch({ value, onChange }: { value: ResultLanguage; onChange: (language: ResultLanguage) => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={value === "en" ? "Response language" : "ရလဒ်ဘာသာစကား"}>
      <span className="text-xs text-muted-foreground">{value === "en" ? "Language:" : "ဖတ်ရှုမည့်ဘာသာ:"}</span>
      <button type="button" aria-pressed={value === "my"} onClick={() => { setPreferredLanguage("my"); onChange("my"); }} className={`btn min-h-11 px-4 py-2 text-xs ${value === "my" ? "btn-primary" : "btn-ghost"}`}>မြန်မာဘာသာ</button>
      <button type="button" aria-pressed={value === "en"} onClick={() => { setPreferredLanguage("en"); onChange("en"); }} className={`btn min-h-11 px-4 py-2 text-xs ${value === "en" ? "btn-primary" : "btn-ghost"}`}>English</button>
    </div>
  );
}

export function BilingualText({ value, language, className = "" }: { value: string; language: ResultLanguage; className?: string }) {
  return <span className={className}>{localizeBilingual(value, language)}</span>;
}

export function ReadableAnswer({ value, language }: { value: string; language: ResultLanguage }) {
  const content = localizeBilingual(value, language);
  const lines = content.split(/\r?\n/);
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={index} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
      : part
  );
  return (
    <div className="space-y-2 text-sm leading-7">
      {lines.map((raw, index) => {
        const line = raw.trim();
        if (!line) return <div key={index} className="h-1" />;
        if (/^#{1,3}\s/.test(line)) return <h3 key={index} className="pt-2 font-semibold text-primary">{inline(line.replace(/^#{1,3}\s*/, ""))}</h3>;
        if (/^\d+[.)]\s/.test(line)) return <p key={index} className="pl-2">{inline(line)}</p>;
        if (/^[-•]\s/.test(line)) return <p key={index} className="pl-4 before:mr-2 before:text-primary before:content-['•']">{inline(line.replace(/^[-•]\s*/, ""))}</p>;
        if (/^(အဖြေတို|အဆင့်လိုက်လုပ်နည်း|ဥပမာ|သတိပြုရန်|စစ်ဆေးရန်|Short answer|Steps|Example|Notes)\s*[:：]?$/i.test(line)) return <h3 key={index} className="pt-2 font-semibold text-primary">{line}</h3>;
        return <p key={index}>{inline(line)}</p>;
      })}
    </div>
  );
}

export function PageHeader({ title, desc }: { title: string; desc: string }) {
  const en = useUiLanguage() === "en";
  const titles: Record<string, string> = {
    "တည်းဖြတ်ရေး အကူ": "Editing Assistant", "Video Editing": "Video Editing", "Gaming Creator Studio": "Gaming Creator Studio",
    "Smart Content Studio": "Smart Content Studio",
    "AI Usage & Limits": "AI Usage & Limits", "MOBA Video Discovery": "MOBA Video Discovery",
    "မြန်မာ Caption နှင့် Hashtag": "Captions & Hashtags", "Gaming Content အိုင်ဒီယာ": "Gaming Content Ideas",
    "သိမ်းထားသော မှတ်တမ်းများ": "Saved Results", "About — အကြောင်းအရာ": "About",
    "Hero Encyclopedia": "Hero Encyclopedia", "TikTok Creator Hub": "TikTok Creator Hub", "Creator Control Center": "Settings",
  };
  const descriptions: Record<string, string> = {
    "Content ဖန်တီးခြင်းမှ Video Editing အထိ Project တစ်ခုတည်းနဲ့ ဆက်တိုက်လုပ်ဆောင်ပါ။": "Create and manage your gaming content and video editing in one project.",
    "Content Creation မှ မျှဝေထားသော Project Settings ကို အသုံးပြုပြီး Timeline၊ Subtitle၊ Audio နဲ့ Export Workflow ကို အသေးစိတ်စီစဉ်ပါ။": "Use shared project settings from Content Creation to plan your timeline, subtitles, audio, and export workflow.",
    "ဂိမ်းအကြောင်းအရာတစ်ခုကနေ Idea၊ Script၊ Caption၊ Hashtag နဲ့ Platform ပုံစံများကို တစ်နေရာတည်း ဖန်တီးပါ။": "Create ideas, scripts, captions, hashtags, and platform-specific versions from one gaming topic.",
    "ကစားနေတဲ့ ဂိမ်းအမည် ရေးပြီး ဗီဒီယို အိုင်ဒီယာ ယူပါ။": "Enter a game name to generate video ideas.",
    "ဗီဒီယိုအကြောင်း တိုတိုရေးပြီး Caption ယူပါ။": "Briefly describe your video to generate captions.",
    "Gaming Video အတွက် Hook၊ Timeline၊ Subtitle၊ Audio နဲ့ Export Workflow ကို သင့် Editing App နှင့် Video ပုံစံအလိုက် အကြံပြုပေးမည့် AI နည်းပြ။": "Get editing guidance for hooks, timelines, subtitles, audio, and export workflows based on your editing app and video format.",
    "အကောင့်စစ်ဆေးခြင်း၊ စွမ်းဆောင်ရည်သုံးသပ်ခြင်းနှင့် Gaming Content တိုးတက်ရေးကို တစ်နေရာတည်းမှာ စီမံပါ။": "Manage account checks, performance reviews, and gaming content growth in one place.",
    "ဂိမ်းနာမည်နဲ့ Hero / Character နာမည်ကို ရှာပြီး အချက်အလက်အသေးစိတ် လေ့လာပါ။": "Find a hero or character by game and explore its details.",
    "Creator Profile၊ AI အပြုအမူ၊ Website ပုံစံ၊ အသိပေးချက်နှင့် သင့်ဒေတာများကို တစ်နေရာတည်းမှ စီမံပါ။": "Manage your creator profile, website language, AI preferences, appearance, and account data in one place.",
    "သင့် AI အသုံးပြုမှု၊ သတ်မှတ်ထားသော Limit နှင့် Admin အတွက် App တစ်ခုလုံး၏ Gemini အသုံးပြုမှုကို ကြည့်ရှုပါ။": "Review your AI usage limits and, for admins, app-wide Gemini usage.",
  };
  return (
    <header className="page-heading">
      <span className="page-heading-kicker">{en ? "CREATOR WORKSPACE" : "CREATOR WORKSPACE"}</span>
      <h1 className="font-display font-bold text-foreground">{en ? titles[title] ?? title : title}</h1>
      <p className="text-sm text-muted-foreground">{en ? descriptions[desc] ?? desc : desc}</p>
    </header>
  );
}

export function DemoNotice({ children }: { children?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children ?? "စမ်းသပ်ဗားရှင်း — ရလဒ်များသည် နမူနာ ဒေတာသာ ဖြစ်ပါသည်။ AI ခွဲခြမ်းစိတ်ဖြာမှု မချိတ်ဆက်ရသေးပါ။"}</span>
    </div>
  );
}

export function Steps({ items }: { items: string[] }) {
  return (
    <ol className="mb-5 grid gap-2 sm:grid-cols-3">
      {items.map((s, i) => (
        <li key={i} className="flex min-h-11 items-center gap-2 rounded-2xl bg-secondary px-3 py-2 text-sm shadow-sm">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{i + 1}</span>{s}
        </li>
      ))}
    </ol>
  );
}

export function RunButton({ status, onClick, onCancel, label, disabled }: { status: TaskStatus; onClick: () => void; onCancel?: () => void; label: string; disabled?: boolean }) {
  const en = useUiLanguage() === "en";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-primary" onClick={onClick} disabled={disabled || status === "loading"}>
        {status === "loading" ? <NeonLoading compact label={en ? "Working..." : "လုပ်ဆောင်နေသည်..."} /> : status === "success" ? <><CheckCircle2 className="h-4 w-4" />{en ? "Run again" : "ထပ်လုပ်ရန်"}</> : en ? ({ "အိုင်ဒီယာ ယူရန်": "Generate Ideas", "Caption ဖန်တီးရန်": "Generate Captions", "Editing အကြံပြုချက် ရယူရန်": "Get Editing Advice", "ရှာဖွေမယ်": "Search", "Statistics ရှာဖွေပြီး သုံးသပ်ရန်": "Fetch & Analyze Statistics" } as Record<string,string>)[label] ?? label : label}
      </button>
      {status === "loading" && onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{en ? "Cancel" : "ရပ်တန့်ရန်"}</button>}
    </div>
  );
}

export function Result({ status, error, empty, children, onCancel, onRetry }: { status: TaskStatus; error: string | null; empty: string; children: ReactNode; onCancel?: () => void; onRetry?: () => void }) {
  const en = useUiLanguage() === "en";
  if (status === "loading") return (
    <div className="panel flex flex-col items-center gap-4 py-6 text-center text-sm text-muted-foreground" aria-busy="true">
      <NeonLoading variant="ai" label={en ? "Working, please wait..." : "လုပ်ဆောင်နေပါသည်၊ ခဏစောင့်ပါ..."} caption={en ? "AI core is processing your request" : "AI က သင့်တောင်းဆိုချက်ကို လုပ်ဆောင်နေပါသည်"} />
      <div className="w-full max-w-md space-y-3" aria-hidden="true"><div className="skeleton h-4 w-3/4 mx-auto" /><div className="skeleton h-4 w-1/2 mx-auto" /><div className="skeleton h-24 w-full" /></div>
      {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{en ? "Cancel" : "ရပ်တန့်ရန်"}</button>}
    </div>
  );
  if (status === "error") return (
    <div role="alert" className="panel state-error flex items-start gap-3 border-destructive/50 bg-destructive/10 text-sm">
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
      <div className="space-y-3"><div><p className="font-semibold text-destructive">{en ? "Something went wrong" : "မအောင်မြင်ပါ"}</p><p>{error}</p></div>{onRetry && <button type="button" className="btn btn-primary" onClick={onRetry}>{en ? "Try again" : "ပြန်ကြိုးစားရန်"}</button>}</div>
    </div>
  );
  if (status === "success") return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-success"><CheckCircle2 className="h-4 w-4" />{en ? "Completed" : "အောင်မြင်ပါသည်"}</div>
      {children}
    </div>
  );
  return (
    <div className="panel state-empty flex flex-col items-center gap-3 border-dashed py-10 text-center text-sm text-muted-foreground">
      <span className="section-icon-chip"><Inbox className="h-6 w-6" /></span>{empty}
    </div>
  );
}

const MAX_MB = 50;
const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);
const ALLOWED_VIDEO_EXTENSIONS = /\.(mp4|mov|webm)$/i;
/** 16:9 upload + preview. Video is shown letterboxed (object-contain) — never cropped or converted. */
export function VideoUpload({ file, onChange, videoRef }: { file: File | null; onChange: (f: File | null) => void; videoRef?: React.RefObject<HTMLVideoElement | null> }) {
  const en = useUiLanguage() === "en";
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) { setUrl(null); return; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const pick = (f?: File) => {
    if (!f) return;
    const validType = ALLOWED_VIDEO_TYPES.has(f.type) || (!f.type && ALLOWED_VIDEO_EXTENSIONS.test(f.name));
    if (!validType || !ALLOWED_VIDEO_EXTENSIONS.test(f.name)) {
      setErr(en ? "Choose an MP4, MOV, or WEBM video file." : "MP4, MOV သို့မဟုတ် WEBM ဗီဒီယိုဖိုင်ကိုသာ ရွေးပါ။");
      return;
    }
    if (f.size > MAX_MB * 1024 * 1024) {
      setErr(en ? "The file must be no larger than " + MAX_MB + " MB." : "ဖိုင်အရွယ်အစား " + MAX_MB + "MB ထက် မကျော်ရပါ။");
      return;
    }
    setErr(null);
    onChange(f);
  };
  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
        className={"relative aspect-video w-full overflow-hidden rounded-3xl border-2 border-dashed bg-background transition " + (drag ? "border-primary" : "border-border")}>
        {url ? (
          <video ref={videoRef} src={url} controls playsInline preload="metadata" className="h-full w-full object-contain" aria-label={en ? "Selected video preview" : "ရွေးချယ်ထားသော ဗီဒီယို အစမ်းကြည့်ရန်"} />
        ) : (
          <button type="button" onClick={() => input.current?.click()} className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground hover:text-foreground">
            <Upload className="h-10 w-10 text-primary" aria-hidden="true" />
            <span className="font-semibold text-foreground">{en ? "Drop a video here or choose a file" : "ဗီဒီယိုကို ဤနေရာသို့ ဆွဲထည့်ပါ သို့မဟုတ် နှိပ်၍ ရွေးပါ"}</span>
            <span>MP4 / MOV / WEBM • {MAX_MB}MB {en ? "max" : "အထိ"}</span>
          </button>
        )}
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-background/80 px-2 py-0.5 text-xs font-bold text-primary">16:9</span>
      </div>
      <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" className="sr-only" aria-label={en ? "Choose a video file" : "ဗီဒီယိုဖိုင် ရွေးရန်"} onChange={(e) => { pick(e.target.files?.[0]); e.currentTarget.value = ""; }} />
      {err && <p role="alert" className="flex items-center gap-1 text-sm text-destructive"><AlertTriangle className="h-4 w-4" aria-hidden="true" />{err}</p>}
      {file && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex min-w-0 items-center gap-2 text-success"><Film className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="break-all">{file.name} ({(file.size / 1048576).toFixed(1)}MB) — {en ? "Selected" : "ရွေးချယ်ပြီးပါပြီ"}</span></span>
          <button type="button" className="btn btn-ghost min-h-11 px-4 py-2 text-xs" onClick={() => { onChange(null); setErr(null); if (input.current) input.current.value = ""; }}>{en ? "Remove" : "ဖယ်ရှားရန်"}</button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{en ? "The original aspect ratio is preserved; the video is not cropped or converted." : "မူရင်း video ပုံစံအချိုးကို ထိန်းထားပြီး အလိုအလျောက် ဖြတ်တောက်ခြင်း သို့မဟုတ် ပြောင်းလဲခြင်း မပြုပါ။"}</p>
    </div>
  );
}

export function seo(title: string, description: string) {
  const t = `${title} | MY GAMING AI AGENT`;
  return { meta: [
    { title: t }, { name: "description", content: description },
    { property: "og:title", content: t }, { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:image", content: "https://burma-gameplay-creator.yupn427.workers.dev/og-image.png" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: t }, { name: "twitter:description", content: description },
    { name: "twitter:image", content: "https://burma-gameplay-creator.yupn427.workers.dev/og-image.png" },
  ] };
}
