import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BarChart3, Clock3, Film, Loader2, Save, Sparkles, Upload, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";

type Highlight = { startSeconds: number; endSeconds: number; title: string; reason: string; score: number; editNotes: string };
type TimelineEvent = { timestampSeconds: number; event: string; confidence: string };
type AnalysisResult = {
  summary: string;
  highlights: Highlight[];
  timeline: TimelineEvent[];
  editingSuggestions: string[];
  aspectRatioAdvice: string;
  confidenceNotes: string;
};
type AnalysisStatus = "idle" | "uploading" | "processing" | "analyzing" | "completed" | "failed";

export const Route = createFileRoute("/_authenticated/gameplay-analyzer")({
  head: () => seo("Gameplay Video Analyzer", "Analyze your gameplay footage and find promising highlight moments."),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: Page,
});

function timeLabel(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}

function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [game, setGame] = useState("");
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [videoPath, setVideoPath] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!analysisId || status === "completed" || status === "failed") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("App အကောင့်ကို ပြန်ဝင်ပါ။");
        const response = await fetch(`/api/gameplay/analyze?id=${encodeURIComponent(analysisId)}`, {
          headers: { Authorization: `Bearer ${token}`, "Cache-Control": "no-store" },
        });
        const payload = await response.json() as { status?: string; result?: AnalysisResult; error?: string };
        if (!response.ok && response.status !== 202) throw new Error(payload.error ?? "Analysis status ရယူ၍ မရပါ။");
        if (cancelled) return;
        if (payload.status === "completed" && payload.result) {
          setResult(payload.result);
          setStatus("completed");
          return;
        }
        if (payload.status === "failed") {
          setError(payload.error ?? "Video Analysis မအောင်မြင်ပါ။");
          setStatus("failed");
          return;
        }
        setStatus(payload.status === "analyzing" ? "analyzing" : "processing");
        timer = setTimeout(() => { void poll(); }, 5000);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Analysis status ရယူ၍ မရပါ။");
        setStatus("failed");
      }
    };
    void poll();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [analysisId, status]);

  const startAnalysis = async () => {
    if (!file) { toast.error("စစ်ဆေးမည့် Video ဖိုင်ကို ရွေးပါ။"); return; }
    if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) {
      toast.error("MP4, WebM သို့မဟုတ် MOV ဖိုင်သာ တင်နိုင်ပါသည်။");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast.error("Video ဖိုင်အရွယ်အစားသည် ၅၀ MB ထက် မကျော်ရပါ။");
      return;
    }
    setStatus("uploading");
    setError("");
    setResult(null);
    setAnalysisId(null);
    setVideoPath(null);
    let uploadedPath: string | null = null;
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("App အကောင့်ကို ပြန်ဝင်ပါ။");
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("App အကောင့်ကို ပြန်ဝင်ပါ။");

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "gameplay.mp4";
      uploadedPath = `${data.user.id}/${crypto.randomUUID()}-${safeName}`;
      const upload = await supabase.storage.from("gameplay-videos").upload(uploadedPath, file, {
        contentType: file.type,
        upsert: false,
      });
      if (upload.error) throw new Error(upload.error.message);
      setVideoPath(uploadedPath);

      const response = await fetch("/api/gameplay/analyze", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          videoPath: uploadedPath,
          videoName: file.name,
          game: game.trim(),
          aspectRatio,
          language,
        }),
      });
      const payload = await response.json() as { id?: string; status?: string; error?: string };
      if (!response.ok || !payload.id) throw new Error(payload.error ?? "Gameplay Analysis စတင်၍ မရပါ။");
      setAnalysisId(payload.id);
      setStatus("processing");
      toast.success("Video တင်ပြီးပါပြီ။ Analysis စတင်နေပါပြီ။");
    } catch (e) {
      if (uploadedPath) await supabase.storage.from("gameplay-videos").remove([uploadedPath]);
      setVideoPath(null);
      setError(e instanceof Error ? e.message : "Video Analysis စတင်၍ မရပါ။");
      setStatus("failed");
    }
  };

  const saveHighlights = async () => {
    if (!result?.highlights.length || !analysisId || !videoPath) return;
    setSaving(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) throw new Error("အကောင့်ဝင်ပါ။");
      const { error: saveError } = await supabase.from("saved_highlights").insert(
        result.highlights.map((item) => ({
          user_id: data.user!.id,
          analysis_id: analysisId,
          video_path: videoPath,
          title: item.title,
          start_seconds: item.startSeconds,
          end_seconds: item.endSeconds,
          score: Math.max(0, Math.min(100, Math.round(item.score))),
          source: "ai",
          aspect_ratio: aspectRatio,
        })),
      );
      if (saveError) throw saveError;
      toast.success("Highlight အကြံပြုချက်များကို Saved ထဲသိမ်းပြီးပါပြီ။");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Highlight များ သိမ်း၍ မရပါ။");
    } finally {
      setSaving(false);
    }
  };

  const busy = status === "uploading" || status === "processing" || status === "analyzing";
  const labels: Record<AnalysisStatus, string> = {
    idle: "Video ရွေးပြီး Analysis စတင်ပါ",
    uploading: "Video ကို Secure Storage သို့ တင်နေသည်...",
    processing: "Gemini က Video ဖိုင်ကို ပြင်ဆင်နေသည်...",
    analyzing: "Gameplay ကို AI ဖြင့် သုံးသပ်နေသည်...",
    completed: "Analysis ပြီးပါပြီ",
    failed: "Analysis မအောင်မြင်ပါ",
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Gameplay Video Analyzer" desc="Gameplay Video ကို စစ်ဆေးပြီး Highlight အချိန်များ၊ Editing အကြံပြုချက်များနှင့် Final Review ရယူပါ။" />
      <section className="panel space-y-4">
        <div className="flex items-start gap-3">
          <Film className="mt-1 h-5 w-5 shrink-0 text-primary" />
          <div>
            <h2 className="font-semibold">Video Upload & Analysis</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">သင့်ကိုယ်ပိုင် Gameplay Video ကို Private Storage ထဲသိမ်းပြီး AI နဲ့ သုံးသပ်ပါမယ်။ မူရင်း Video ကို ပြင်ဆင်ခြင်း၊ ဖြတ်တောက်ခြင်း သို့မဟုတ် အစားထိုးခြင်း မလုပ်ပါ။</p>
          </div>
        </div>
        <label className="block rounded-xl border-2 border-dashed border-border bg-secondary/30 p-5 text-center">
          <Upload className="mx-auto h-7 w-7 text-primary" />
          <span className="mt-2 block text-sm font-semibold">{file?.name ?? "MP4 / WebM / MOV Video ရွေးရန်"}</span>
          <span className="mt-1 block text-xs text-muted-foreground">အများဆုံး ၅၀ MB · Private Storage</span>
          <input className="mt-3 block w-full text-sm" type="file" accept="video/mp4,video/webm,video/quicktime" disabled={busy} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">Game Name (Optional)<input className="field mt-1 w-full" value={game} onChange={(event) => setGame(event.target.value)} placeholder="Mobile Legends, PUBG Mobile..." maxLength={100} disabled={busy} /></label>
          <label className="block text-sm">Original Aspect Ratio<select className="field mt-1 w-full" value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value)} disabled={busy}><option>16:9</option><option>9:16</option><option>1:1</option></select></label>
        </div>
        <label className="block text-sm">Analysis Language<select className="field mt-1 w-full" value={language} onChange={(event) => setLanguage(event.target.value as "my" | "en")} disabled={busy}><option value="my">မြန်မာ</option><option value="en">English</option></select></label>
        <button className="btn btn-primary w-full" disabled={!file || busy} onClick={() => void startAnalysis()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? labels[status] : "Gameplay Analysis စတင်ရန်"}
        </button>
        {busy && <p className="text-center text-xs text-muted-foreground">Video အရွယ်အစားနှင့် Gemini processing အပေါ်မူတည်ပြီး အချိန်ယူနိုင်ပါသည်။ စာမျက်နှာကို ဖွင့်ထားပါ။</p>}
        {error && <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      </section>

      {result && (
        <>
          <section className="panel space-y-3">
            <div className="flex items-center gap-2 font-semibold"><BarChart3 className="h-5 w-5 text-primary" />Final Video Review</div>
            <p className="text-sm leading-7">{result.summary}</p>
            <div className="rounded-lg bg-secondary/40 p-3 text-sm leading-6"><strong>Aspect Ratio:</strong> {result.aspectRatioAdvice}</div>
            <p className="text-xs leading-5 text-muted-foreground">{result.confidenceNotes}</p>
          </section>
          <section className="panel space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Automatic Highlight Finder</h2>
              <span className="text-xs text-muted-foreground">{result.highlights.length} highlights</span>
            </div>
            {result.highlights.length ? result.highlights.map((item, index) => (
              <article key={index} className="rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">{item.title}</h3>
                  <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">{Math.round(item.score)}/100</span>
                </div>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />{timeLabel(item.startSeconds)} – {timeLabel(item.endSeconds)}</p>
                <p className="mt-2 text-sm leading-6">{item.reason}</p>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{item.editNotes}</p>
              </article>
            )) : <p className="text-sm text-muted-foreground">ထင်ရှားသော Highlight မတွေ့ပါ။</p>}
            {result.highlights.length > 0 && <button className="btn btn-secondary" disabled={saving} onClick={() => void saveHighlights()}><Save className="h-4 w-4" />{saving ? "သိမ်းနေသည်..." : "Highlight အားလုံး Saved ထဲသိမ်းရန်"}</button>}
          </section>
          <section className="panel space-y-3">
            <h2 className="font-semibold">Gameplay Timeline</h2>
            {result.timeline.map((item, index) => (
              <div key={index} className="flex gap-3 border-t border-border pt-3 text-sm">
                <span className="shrink-0 font-semibold text-primary">{timeLabel(item.timestampSeconds)}</span>
                <span className="flex-1 leading-6">{item.event}</span>
                <span className="text-xs text-muted-foreground">{item.confidence}</span>
              </div>
            ))}
          </section>
          <section className="panel space-y-3">
            <h2 className="font-semibold">Editing Suggestions</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6">{result.editingSuggestions.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </section>
        </>
      )}

      <p className="text-xs leading-5 text-muted-foreground">မှတ်ချက် — Gemini Video API သည် ပုံရိပ်ကို ပုံမှန်အားဖြင့် တစ်စက္ကန့်လျှင် တစ်ဖရိမ်နှုန်းဖြင့် စစ်ဆေးနိုင်သောကြောင့် အလွန်မြန်သော Gameplay အခိုက်အတန့်အချို့ကို လွတ်သွားနိုင်ပါသည်။ AI အကြံပြုချက်များကို ကိုယ်တိုင်ပြန်စစ်ပါ။ ဒီ Tool က Video ကို အလိုအလျောက် Render / Export မလုပ်ပါ။</p>
    </div>
  );
}
