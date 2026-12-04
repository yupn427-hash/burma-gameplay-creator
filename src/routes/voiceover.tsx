import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Download, FileAudio, Mic2, Sparkles, Volume2, WandSparkles } from "lucide-react";
import { PageHeader, seo, useUiLanguage } from "@/components/app/ui";
import { toast } from "sonner";

export const Route = createFileRoute("/voiceover")({
  head: () => seo("AI Voice-over Studio", "မြန်မာနှင့် English Gaming Script များကို AI အသံအဖြစ် ပြောင်းပါ"),
  component: Page,
});

type Language = "my" | "en" | "mixed";
type ApiResult = { script?: string; audioBase64?: string; mimeType?: string; fileName?: string; error?: string };

function Page() {
  const en = useUiLanguage() === "en";
  const [language, setLanguage] = useState<Language>(en ? "en" : "my");
  const [prompt, setPrompt] = useState("");
  const [scriptLength, setScriptLength] = useState<"short" | "standard" | "long">("standard");
  const [script, setScript] = useState("");
  const [voice, setVoice] = useState("Kore");
  const [style, setStyle] = useState("energetic gaming narrator");
  const [busy, setBusy] = useState<"script" | "speak" | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [fileName, setFileName] = useState("burma-gameplay-voiceover.wav");
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => { setLanguage(en ? "en" : "my"); }, [en]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  const clearAudio = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    setFileName("burma-gameplay-voiceover.wav");
  };

  const callApi = async (body: Record<string, string>) => {
    const response = await fetch("/api/voiceover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({})) as ApiResult;
    if (!response.ok) throw new Error(result.error || (en ? "Request failed." : "လုပ်ဆောင်၍ မရပါ။"));
    return result;
  };

  const generateScript = async () => {
    if (prompt.trim().length < 5) return;
    setBusy("script");
    try {
      const result = await callApi({ action: "script", prompt, language, length: scriptLength });
      clearAudio();
      setScript(result.script ?? "");
      toast.success(en ? "Script generated." : "Voice-over Script ရေးပြီးပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Script ဖန်တီး၍ မရပါ။");
    } finally { setBusy(null); }
  };

  const generateVoice = async () => {
    if (script.trim().length < 2) return;
    setBusy("speak");
    try {
      const result = await callApi({ action: "speak", text: script, language, voice, style });
      if (!result.audioBase64) throw new Error(en ? "No audio returned." : "အသံဖိုင် မရရှိပါ။");
      const bytes = Uint8Array.from(atob(result.audioBase64), (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: result.mimeType || "audio/wav" }));
      setAudioUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
      setFileName(result.fileName || "burma-gameplay-voiceover.wav");
      toast.success(en ? "Voice-over is ready." : "Voice-over အသံဖိုင် အဆင်သင့်ဖြစ်ပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "အသံထုတ်၍ မရပါ။");
    } finally { setBusy(null); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      <PageHeader title="AI Voice-over Studio" desc={en ? "Turn a gaming brief into a bilingual script and natural AI narration." : "Gaming Prompt ကနေ မြန်မာ၊ English Script နဲ့ AI Voice-over အသံဖိုင် ဖန်တီးပါ။"} />
      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><WandSparkles className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "01 · Create your script" : "၀၁ · Script ဖန်တီးရန်"}</h2><p className="text-xs text-muted-foreground">{en ? "Describe the video or paste your own script." : "Video အကြောင်းအရာ Prompt ရေးပါ၊ သို့မဟုတ် ကိုယ်ပိုင် Script ကို တိုက်ရိုက်ထည့်ပါ။"}</p></div></div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Video prompt" : "Video Prompt"}<textarea className="field min-h-24 w-full" maxLength={1200} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={en ? "Example: Create an exciting 30-second Mobile Legends hero introduction..." : "ဥပမာ - Mobile Legends Hero တစ်ယောက်အကြောင်း စိတ်လှုပ်ရှားစရာ ၃၀ စက္ကန့် Video Script ရေးပေးပါ..."}/></label>
        <div className="flex flex-wrap gap-2">
          {([{value:"my",label:"မြန်မာ"},{value:"en",label:"English"},{value:"mixed",label:"မြန်မာ + English"}] as const).map((item) => <button key={item.value} type="button" onClick={() => setLanguage(item.value)} aria-pressed={language===item.value} className={"rounded-lg border px-3 py-2 text-xs font-semibold " + (language===item.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{item.label}</button>)}
        </div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Script length" : "Script အရှည်"}
          <select className="field w-full sm:max-w-xs" value={scriptLength} onChange={(event) => setScriptLength(event.target.value as "short" | "standard" | "long")}>
            <option value="short">{en ? "Short · 30–45 seconds" : "အတို · ၃၀–၄၅ စက္ကန့်"}</option>
            <option value="standard">{en ? "Standard · 60–90 seconds" : "ပုံမှန် · ၁–၁.၅ မိနစ်"}</option>
            <option value="long">{en ? "Long · 2–3 minutes" : "အရှည် · ၂–၃ မိနစ်"}</option>
          </select>
        </label>
        <button type="button" disabled={busy!==null || prompt.trim().length<5} onClick={generateScript} className="btn btn-secondary inline-flex items-center gap-2"><Sparkles className="h-4 w-4"/>{busy==="script" ? (en?"Writing...":"ရေးသားနေသည်...") : (en?"Generate script from prompt":"Prompt မှ Script ရေးပေးရန်")}</button>
      </section>

      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300"><Mic2 className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "02 · Voice-over" : "၀၂ · အသံထုတ်ရန်"}</h2><p className="text-xs text-muted-foreground">{en ? "Edit the script, choose a voice and generate audio." : "Script ကို ပြင်ဆင်ပြီး အသံပုံစံ ရွေးကာ အသံဖိုင်ထုတ်ပါ။"}</p></div></div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Voice-over script" : "အသံဖတ်မည့် Script"}<textarea className="field min-h-44 w-full" maxLength={6000} value={script} onChange={(event) => { const nextScript = event.target.value; if (nextScript !== script) clearAudio(); setScript(nextScript); }} placeholder={en ? "Your script will appear here. You can also type or paste text directly..." : "AI ရေးပေးထားတဲ့ Script ဒီမှာပေါ်လာပါမယ်။ ကိုယ်တိုင်လည်း ရေးထည့်နိုင်ပါတယ်..."}/><span className="block text-right text-[11px] text-muted-foreground">{script.length}/6000</span></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">{en ? "Voice" : "အသံရွေးချယ်ရန်"}<select className="field w-full" value={voice} onChange={(event) => setVoice(event.target.value)}><option value="Kore">Kore · Firm</option><option value="Puck">Puck · Upbeat</option><option value="Zephyr">Zephyr · Bright</option><option value="Aoede">Aoede · Breezy</option><option value="Fenrir">Fenrir · Excitable</option><option value="Charon">Charon · Informative</option></select></label>
          <label className="space-y-1 text-sm font-medium">{en ? "Speaking style" : "ပြောဟန်ရွေးချယ်ရန်"}<select className="field w-full" value={style} onChange={(event) => setStyle(event.target.value)}><option value="energetic gaming narrator">{en ? "Energetic gaming narrator" : "တက်ကြွတဲ့ Gaming အသံ"}</option><option value="calm and clear storyteller">{en ? "Calm storyteller" : "အေးဆေးရှင်းလင်းသော အသံ"}</option><option value="excited esports commentator">{en ? "Esports commentator" : "Esports Commentator"}</option><option value="friendly conversational creator">{en ? "Friendly creator" : "ဖော်ရွေတဲ့ Creator အသံ"}</option></select></label>
        </div>
        <button type="button" disabled className="btn btn-primary inline-flex items-center gap-2" title={en ? "Free Burmese TTS provider not configured" : "အခမဲ့ မြန်မာ TTS Engine မချိတ်ဆက်ရသေးပါ"}><AudioLines className="h-4 w-4"/>{en ? "Free TTS setup pending" : "အခမဲ့ TTS Engine ချိတ်ဆက်ရန် စောင့်ဆိုင်းနေသည်"}</button>
        <p className="text-xs leading-5 text-muted-foreground">{en ? "Audio generation is temporarily unavailable while a free, non-Gemini provider with verified Burmese support is being selected. Script writing remains available." : "မြန်မာဘာသာကို ထောက်ပံ့ကြောင်း စမ်းသပ်အတည်ပြုထားတဲ့ Gemini မဟုတ်သော အခမဲ့ TTS Engine ကို မရွေးချယ်ရသေးတဲ့အတွက် အသံထုတ်လုပ်မှုကို ယာယီပိတ်ထားပါတယ်။ Script ရေးသားခြင်းကို ဆက်လက်အသုံးပြုနိုင်ပါတယ်။"}</p>
      </section>

      {audioUrl && <section className="panel space-y-3 p-4 sm:p-6"><div className="flex items-center gap-2 font-bold"><FileAudio className="h-5 w-5 text-primary"/>{en ? "Your audio is ready" : "အသံဖိုင် အဆင်သင့်ဖြစ်ပါပြီ"}</div><audio ref={audioRef} controls src={audioUrl} className="w-full"/><div className="flex flex-wrap gap-2"><a href={audioUrl} download={fileName} className="btn btn-primary inline-flex items-center gap-2"><Download className="h-4 w-4"/>{en ? "Download WAV" : "WAV သိမ်းရန်"}</a><button type="button" onClick={clearAudio} className="btn btn-secondary inline-flex items-center gap-2"><Volume2 className="h-4 w-4"/>{en ? "Clear audio" : "အသံဖိုင်ဖယ်ရှားရန်"}</button></div></section>}
    </div>
  );
}
