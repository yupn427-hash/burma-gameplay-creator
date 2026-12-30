import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bot, CheckCircle2, Clock3, Copy, Download, LoaderCircle, Play, RotateCcw, Save, Sparkles, XCircle } from "lucide-react";
import { generateContentPackage, type ContentPackageItem, type ContentPackageInput } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/creator-agent")({
  head: () => seo("Creator AI Agent", "Autonomous gaming content creation agent"),
  component: CreatorAgentPage,
});

type AgentProject = {
  id: string;
  createdAt: string;
  input: ContentPackageInput;
  items: ContentPackageItem[];
};
type StepState = "pending" | "running" | "complete" | "failed";
type AgentStep = { id: string; label: string; detail: string; state: StepState };

const STORAGE_KEY = "bgc:creator-agent-projects:v1";
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const initialSteps = (): AgentStep[] => [
  { id: "brief", label: "အလုပ်အကြောင်းအရာ စိစစ်ခြင်း", detail: "Game၊ audience၊ platform နဲ့ video brief ကို စစ်ဆေးမယ်။", state: "pending" },
  { id: "create", label: "အကြောင်းအရာစိစစ်ပြီး Content ဖန်တီးခြင်း", detail: "သင်ပေးထားတဲ့ brief အပေါ် အခြေခံပြီး package ၅ ခု ဖန်တီးမယ်။", state: "pending" },
  { id: "save", label: "Project အလိုအလျောက် သိမ်းဆည်းခြင်း", detail: "ဖန်တီးပြီးတဲ့ရလဒ်ကို ဒီ Browser ထဲမှာ ၃၀ ရက် သိမ်းမယ်။", state: "pending" },
];

function readProjects(): AgentProject[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    const cutoff = Date.now() - RETENTION_MS;
    return value.filter((item): item is AgentProject =>
      Boolean(item && typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.createdAt === "string" &&
        Number.isFinite(Date.parse(item.createdAt)) &&
        Date.parse(item.createdAt) >= cutoff &&
        item.input && typeof item.input === "object" &&
        Array.isArray(item.items),
      ),
    ).slice(0, 20);
  } catch {
    return [];
  }
}

function AgentStepRow({ step }: { step: AgentStep }) {
  const icon = step.state === "complete"
    ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
    : step.state === "running"
      ? <LoaderCircle className="h-5 w-5 animate-spin text-primary" />
      : step.state === "failed"
        ? <XCircle className="h-5 w-5 text-destructive" />
        : <Clock3 className="h-5 w-5 text-muted-foreground" />;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border p-3">
      <div className="mt-0.5">{icon}</div>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{step.label}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.detail}</p>
      </div>
    </div>
  );
}

function CreatorAgentPage() {
  const [game, setGame] = useState("Honor of Kings Global");
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("မြန်မာ Gaming ပရိသတ်");
  const [platform, setPlatform] = useState<ContentPackageInput["platform"]>("tiktok");
  const [duration, setDuration] = useState<ContentPackageInput["duration"]>("60");
  const [tone, setTone] = useState<ContentPackageInput["tone"]>("competitive");
  const [language, setLanguage] = useState<ContentPackageInput["language"]>("my");
  const [steps, setSteps] = useState<AgentStep[]>(initialSteps);
  const [running, setRunning] = useState(false);
  const [projects, setProjects] = useState<AgentProject[]>([]);
  const [activeProject, setActiveProject] = useState<AgentProject | null>(null);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const preferences = getCreatorPreferences();
    setGame(preferences.game || "Honor of Kings Global");
    setTone(preferences.tone === "funny" || preferences.tone === "professional" || preferences.tone === "friendly" ? preferences.tone : "competitive");
    setLanguage(preferences.language);
    const loaded = readProjects();
    setProjects(loaded);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
    } catch {
      // Existing projects remain available in component state for this session.
    }
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const updateStep = (id: string, state: StepState, detail?: string) => {
    setSteps((current) => current.map((step) => step.id === id
      ? { ...step, state, ...(detail ? { detail } : {}) }
      : step));
  };

  const startAgent = async () => {
    if (running) return;
    if (!game.trim() || !topic.trim()) {
      toast.error("Game နဲ့ Content အကြောင်းအရာကို ဖြည့်ပါ။");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError("");
    setActiveProject(null);
    setSteps(initialSteps());
    updateStep("brief", "running");
    try {
      const input: ContentPackageInput = { game: game.trim(), topic: topic.trim(), audience: audience.trim(), platform, duration, tone, language };
      updateStep("brief", "complete", "Brief အချက်အလက်တွေ စစ်ဆေးပြီးပါပြီ။");
      updateStep("create", "running", "AI က သင်ပေးထားတဲ့ brief ကို အသုံးပြုပြီး Content Package ၅ ခု ဖန်တီးနေပါတယ်။");
      const items = await generateContentPackage(input, controller.signal);
      if (controller.signal.aborted) return;
      if (!items.length) throw new Error("AI က Content Package မထုတ်ပေးခဲ့ပါ။");
      updateStep("create", "complete", "Content Package ၅ ခု ဖန်တီးပြီးပါပြီ။");
      updateStep("save", "running");
      const project: AgentProject = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), input, items };
      const next = [project, ...readProjects()].slice(0, 20);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        throw new Error("Browser Storage ပြည့်နေခြင်း သို့မဟုတ် ပိတ်ထားခြင်းကြောင့် Project ကို သိမ်းမရပါ။");
      }
      setProjects(next);
      setActiveProject(project);
      updateStep("save", "complete", "Project ကို ဒီ Browser ထဲမှာ အလိုအလျောက် သိမ်းပြီးပါပြီ။");
      toast.success("Creator Agent အလုပ်ပြီးပါပြီ။");
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        setError("လုပ်ဆောင်မှုကို ရပ်လိုက်ပါပြီ။");
        setSteps((current) => current.map((step) => step.state === "running" ? { ...step, state: "pending", detail: "အသုံးပြုသူက ရပ်ဆိုင်းခဲ့သည်။" } : step));
      } else {
        const message = cause instanceof Error ? cause.message : "မသိရှိသော Error ဖြစ်ပွားခဲ့သည်။";
        setError(message);
        setSteps((current) => current.map((step) => step.state === "running" ? { ...step, state: "failed", detail: message } : step));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  };

  const stopAgent = () => abortRef.current?.abort();

  const copyScript = async (script: string) => {
    try {
      await navigator.clipboard.writeText(script);
      toast.success("Script ကူးယူပြီးပါပြီ။");
    } catch {
      toast.error("Clipboard သို့ ကူးယူ၍ မရပါ။");
    }
  };

  const exportProject = (project: AgentProject) => {
    const content = [
      `CREATOR AGENT PROJECT: ${project.input.game}`,
      `Created: ${project.createdAt}`,
      `Topic: ${project.input.topic}`,
      ...project.items.flatMap((item, index) => [
        "", `========== CONTENT ${index + 1}: ${item.title} ==========`,
        "HOOK", item.hook, "SCRIPT", item.script, "CAPTION", item.caption,
        "HASHTAGS", item.hashtags.join(" "), "CTA", item.cta,
        "TIKTOK", item.tiktokVersion, "FACEBOOK REELS", item.facebookVersion,
        "ACCURACY NOTE", item.accuracyNote,
      ]),
    ].join("\n\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `creator-agent-${project.input.game.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const activeItems = activeProject?.items ?? [];
  const projectCountLabel = useMemo(() => `${projects.length} Projects · ၃၀ ရက်အထိ သိမ်းဆည်း`, [projects.length]);

  return (
    <div className="space-y-5 pb-8">
      <PageHeader title="Creator AI Agent" desc="သင့် Gaming Content ကို အဆင့်လိုက် ကိုယ်တိုင်ဖန်တီးပြီး Project အဖြစ် သိမ်းဆည်းပေးမယ့် Agent။" />
      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Bot className="h-6 w-6" /></div>
          <div className="min-w-0 flex-1">
            <p className="font-bold">Agent အလုပ်အပ်ရန်</p>
            <p className="text-xs text-muted-foreground">အချက်အလက်ဖြည့်ပြီး Start နှိပ်ပါ။ ကျန်တာကို Agent က ဆက်လုပ်ပါမယ်။</p>
          </div>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">AUTONOMOUS</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">Game
            <input className="field" maxLength={100} value={game} onChange={(event) => setGame(event.target.value)} placeholder="Honor of Kings Global" disabled={running} />
          </label>
          <label className="space-y-1 text-sm font-medium">Audience
            <input className="field" maxLength={160} value={audience} onChange={(event) => setAudience(event.target.value)} disabled={running} />
          </label>
          <label className="space-y-1 text-sm font-medium sm:col-span-2">Content အကြောင်းအရာ
            <textarea className="field min-h-24" maxLength={240} value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="ဥပမာ - Shangguan ရဲ့ Combo နဲ့ Team Fight မှာ အသုံးချနည်း" disabled={running} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm font-medium">Platform
            <select className="field" value={platform} onChange={(event) => setPlatform(event.target.value as ContentPackageInput["platform"])} disabled={running}>
              <option value="tiktok">TikTok</option><option value="facebook">Facebook Reels</option><option value="both">TikTok + Reels</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">Video Duration
            <select className="field" value={duration} onChange={(event) => setDuration(event.target.value as ContentPackageInput["duration"])} disabled={running}>
              <option value="15">15 seconds</option><option value="30">30 seconds</option><option value="60">60 seconds</option><option value="90">90 seconds</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">Content Tone
            <select className="field" value={tone} onChange={(event) => setTone(event.target.value as ContentPackageInput["tone"])} disabled={running}>
              <option value="competitive">Hype / Competitive</option><option value="funny">Funny</option><option value="professional">Professional</option><option value="friendly">Friendly</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={language === "my"} onChange={(event) => setLanguage(event.target.checked ? "my" : "en")} disabled={running} />
          မြန်မာဘာသာဖြင့် ဖန်တီးမည်
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary min-h-11 flex-1 sm:flex-none" onClick={() => void startAgent()} disabled={running || !game.trim() || !topic.trim()}>
            {running ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? "Agent အလုပ်လုပ်နေသည်..." : "Agent ကို စတင်ပါ"}
          </button>
          {running && <button type="button" className="btn btn-outline min-h-11" onClick={stopAgent}><XCircle className="h-4 w-4" /> ရပ်ရန်</button>}
          {!running && <button type="button" className="btn btn-outline min-h-11" onClick={() => { setSteps(initialSteps()); setError(""); setActiveProject(null); }}><RotateCcw className="h-4 w-4" /> Reset</button>}
        </div>
      </section>

      <section className="panel space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><h2 className="font-bold">Agent လုပ်ဆောင်မှု</h2></div>
        {steps.map((step) => <AgentStepRow key={step.id} step={step} />)}
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <p className="text-xs leading-5 text-muted-foreground">မှတ်ချက် - ဒီဗားရှင်းက လက်ရှိ AI Content Engine ကို အသုံးပြုပြီး Script Package ၅ ခု ဖန်တီးပါတယ်။ Production မှာ Web Search ကို ပိတ်ထားတဲ့အတွက် ပြင်ပ Research ကို အတည်မပြုနိုင်ပါ။ Image နဲ့ Voice Over ကို အလိုအလျောက် မထုတ်သေးပါ။</p>
      </section>

      {activeItems.length > 0 && activeProject && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-lg font-bold">ဖန်တီးပြီးသော Content</h2><p className="text-xs text-muted-foreground">{activeItems.length} Packages · အလိုအလျောက် သိမ်းဆည်းပြီး</p></div>
            <button type="button" className="btn btn-outline min-h-10" onClick={() => exportProject(activeProject)}><Download className="h-4 w-4" /> Export TXT</button>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {activeItems.map((item, index) => (
              <article key={`${activeProject.id}-${index}`} className="panel space-y-3 p-4">
                <div><p className="text-[10px] font-bold tracking-wider text-primary">CONTENT {String(index + 1).padStart(2, "0")} · {item.format}</p><h3 className="mt-1 font-bold">{item.title}</h3></div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3"><p className="text-[10px] font-bold text-primary">HOOK</p><p className="mt-1 text-sm leading-6">{item.hook}</p></div>
                <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Script ကြည့်ရန်</summary><p className="mt-2 whitespace-pre-wrap text-sm leading-7">{item.script}</p><button type="button" className="btn btn-ghost mt-2 min-h-9" onClick={() => void copyScript(item.script)}><Copy className="h-4 w-4" /> Script ကူးရန်</button></details>
                <div><p className="text-[10px] font-bold text-primary">CAPTION</p><p className="mt-1 text-sm">{item.caption}</p></div>
                <p className="text-xs text-muted-foreground">{item.hashtags.join(" ")}</p>
                <p className="text-xs leading-5 text-muted-foreground">Accuracy: {item.accuracyNote}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="panel space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">Project History</h2><p className="text-xs text-muted-foreground">{projectCountLabel}</p></div><span className="text-xs text-muted-foreground">{projects.length}/20</span></div>
        {projects.length === 0 ? <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">ဖန်တီးထားတဲ့ Project မရှိသေးပါ။</p> : projects.map((project) => (
          <div key={project.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{project.input.game} · {project.input.topic}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(project.createdAt).toLocaleString()} · {project.items.length} packages</p></div>
            <button type="button" className="btn btn-outline min-h-9" onClick={() => { setActiveProject(project); setError(""); }}><Save className="h-4 w-4" /> ဖွင့်ရန်</button>
            <button type="button" className="btn btn-ghost min-h-9" onClick={() => exportProject(project)}><Download className="h-4 w-4" /> Export</button>
          </div>
        ))}
      </section>
    </div>
  );
}
