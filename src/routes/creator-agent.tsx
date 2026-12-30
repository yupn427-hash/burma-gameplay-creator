import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Bot, CheckCircle2, Clock3, Copy, Download, LoaderCircle,
  Play, RotateCcw, Save, Sparkles, Trash2, Volume2, XCircle,
} from "lucide-react";
import {
  generateContentPackage,
  loadCreatorAgentCloudProjects,
  saveCreatorAgentCloudProject,
  deleteCreatorAgentCloudProject,
  type ContentPackageInput,
  type ContentPackageItem,
  type CreatorAgentProject,
  type CreatorAgentScriptReview,
} from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import {
  loadCreatorAgentAutomation,
  loadCreatorAgentTaskHistory,
  saveCreatorAgentAutomation,
} from "@/lib/creator-agent.functions";
import { reviewCreatorPackages } from "@/lib/creator-agent-quality";
import {
  deleteCreatorAgentProject,
  loadCreatorAgentProjects,
  saveCreatorAgentProject,
} from "@/lib/creator-agent-storage";
import { extractGeminiAudioBytes } from "@/lib/voiceover-audio";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/creator-agent")({
  head: () => seo("Creator AI Agent", "Autonomous gaming content production workflow"),
  component: CreatorAgentPage,
});

type StepState = "pending" | "running" | "complete" | "failed" | "warning";
type AgentStep = { id: string; label: string; detail: string; state: StepState };

const LEGACY_STORAGE_KEY = "bgc:creator-agent-projects:v1";
const initialSteps = (): AgentStep[] => [
  { id: "brief", label: "အလုပ်အပ်ချက် စိစစ်ခြင်း", detail: "Game၊ topic၊ audience နဲ့ platform ကို စစ်ဆေးမယ်။", state: "pending" },
  { id: "plan", label: "Creator Workflow စီမံခြင်း", detail: "Content angle၊ recording sequence နဲ့ deliverables ကို သတ်မှတ်မယ်။", state: "pending" },
  { id: "create", label: "Content Package ဖန်တီးခြင်း", detail: "AI က package ၅ ခုကို ဖန်တီးမယ်။", state: "pending" },
  { id: "qa", label: "အရည်အသွေး စစ်ဆေးခြင်း", detail: "အချက်အလက်ဖွဲ့စည်းပုံ၊ script၊ hashtag နဲ့ duration ကို စစ်ဆေးမယ်။", state: "pending" },
  { id: "voice", label: "Voice Over အလိုအလျောက် ထုတ်ခြင်း", detail: "ပထမဆုံး Script ကို Gemini TTS ဖြင့် အသံထုတ်မယ်။", state: "pending" },
  { id: "thumbnail", label: "Thumbnail Design ဖန်တီးခြင်း", detail: "API မလိုတဲ့ 1280×720 Thumbnail Design ကို Browser ထဲမှာ ဖန်တီးမယ်။", state: "pending" },
  { id: "save", label: "Project သိမ်းဆည်းခြင်း", detail: "Browser Storage နှင့် အကောင့်ရှိပါက Cloud သို့ Sync လုပ်မယ်။", state: "pending" },
];

function AgentStepRow({ step }: { step: AgentStep }) {
  const icon = step.state === "complete"
    ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
    : step.state === "running"
      ? <LoaderCircle className="h-5 w-5 animate-spin text-primary" />
      : step.state === "failed"
        ? <XCircle className="h-5 w-5 text-destructive" />
        : step.state === "warning"
          ? <AlertTriangle className="h-5 w-5 text-amber-400" />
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

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

async function createThumbnailBlob(game: string, item: ContentPackageItem): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Thumbnail Canvas ကို စတင်၍ မရပါ။");

  const gradient = context.createLinearGradient(0, 0, 1280, 720);
  gradient.addColorStop(0, "#10152d");
  gradient.addColorStop(0.55, "#172c45");
  gradient.addColorStop(1, "#07131f");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1280, 720);

  context.fillStyle = "rgba(20, 220, 190, 0.12)";
  context.beginPath();
  context.arc(1080, 160, 260, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(120, 90, 255, 0.18)";
  context.beginPath();
  context.arc(180, 700, 340, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#62f4d5";
  context.fillRect(72, 82, 12, 550);

  context.textAlign = "left";
  context.fillStyle = "#9af7e5";
  context.font = "700 28px system-ui, sans-serif";
  context.fillText(game.toUpperCase().slice(0, 42), 112, 125);

  const title = item.thumbnailTexts[0] || item.title;
  context.fillStyle = "#ffffff";
  context.font = "800 76px system-ui, 'Noto Sans Myanmar', sans-serif";
  const lines = wrapCanvasText(context, title, 1000);
  lines.forEach((line, index) => context.fillText(line, 112, 280 + index * 100));

  context.fillStyle = "#d6e7f1";
  context.font = "600 30px system-ui, 'Noto Sans Myanmar', sans-serif";
  context.fillText("MY GAMING CREATOR", 112, 630);
  context.textAlign = "right";
  context.fillStyle = "#62f4d5";
  context.font = "800 24px system-ui, sans-serif";
  context.fillText("CREATOR AGENT", 1190, 630);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Thumbnail PNG ကို ထုတ်မရပါ။"));
    }, "image/png");
  });
}

async function reviewCreatorScripts(
  items: ContentPackageItem[],
  language: ContentPackageInput["language"],
  signal: AbortSignal,
): Promise<CreatorAgentScriptReview> {
  const text = items.map((item, index) => `PACKAGE ${index + 1}\n${item.script}`).join("\n\n");
  if (text.length < 80 || text.length > 20_000) {
    throw new Error("AI Script Review အတွက် Script စုစုပေါင်းသည် ၈၀ မှ ၂၀,၀၀၀ စာလုံးအတွင်း ရှိရပါမည်။");
  }
  const response = await fetch("/api/voiceover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "review-script", text, language }),
    signal,
  });
  const payload = await response.json().catch(() => ({})) as {
    error?: string;
    findings?: CreatorAgentScriptReview["findings"];
    overall?: CreatorAgentScriptReview["overall"];
    summary?: string;
  };
  if (!response.ok) throw new Error(payload.error || `AI Script Review မအောင်မြင်ပါ (HTTP ${response.status})။`);
  if (!Array.isArray(payload.findings) ||
      (payload.overall !== "ready" && payload.overall !== "needs_review" && payload.overall !== "not_ready") ||
      typeof payload.summary !== "string") {
    throw new Error("AI Script Review မှ မမှန်ကန်သော Report ပြန်လာပါသည်။");
  }
  return { findings: payload.findings, overall: payload.overall, summary: payload.summary };
}

async function generateVoiceover(script: string, signal: AbortSignal): Promise<Blob> {
  const cleanScript = script
    .replace(/^\s*(HOOK|MAIN CONTENT|CTA)\s*[:：-]?\s*/gim, "")
    .trim();
  if (cleanScript.length < 2) throw new Error("Voice Over အတွက် Script မရှိပါ။");
  if (cleanScript.length > 4000) {
    throw new Error("Script သည် TTS အပိုင်းတစ်ခု၏ စာလုံး ၄,၀၀၀ ကန့်သတ်ချက်ထက် ကျော်နေပါသည်။ Voice Over Studio မှာ အပိုင်းခွဲထုတ်နိုင်ပါသည်။");
  }

  const response = await fetch("/api/voiceover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "speak",
      text: cleanScript,
      voice: "Kore",
      style: "energetic gaming narrator",
    }),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(payload.error || `Voice Over မထုတ်နိုင်ပါ (HTTP ${response.status})။`);
  }

  const payload: unknown = await response.json();
  const audioBytes = extractGeminiAudioBytes(payload);
  if (!audioBytes) throw new Error("Gemini မှ မှန်ကန်သော WAV Audio မရရှိပါ။");
  const audioBuffer = audioBytes.buffer.slice(
    audioBytes.byteOffset,
    audioBytes.byteOffset + audioBytes.byteLength,
  ) as ArrayBuffer;
  return new Blob([audioBuffer], { type: "audio/wav" });
}

function exportProject(project: CreatorAgentProject) {
  const content = [
    `CREATOR AGENT PROJECT: ${project.input.game}`,
    `Created: ${project.createdAt}`,
    `Topic: ${project.input.topic}`,
    `Structure QA Score: ${project.qualityScore}/100`,
    "CONTENT STRATEGY",
    ...project.planIdeas.map((idea, index) => `${index + 1}. ${idea}`),
    ...project.items.flatMap((item, index) => [
      "", `========== CONTENT ${index + 1}: ${item.title} ==========`,
      "HOOK", item.hook, "SCRIPT", item.script, "CAPTION", item.caption,
      "HASHTAGS", item.hashtags.join(" "), "CTA", item.cta,
      "TIKTOK", item.tiktokVersion, "FACEBOOK REELS", item.facebookVersion,
      "ACCURACY NOTE", item.accuracyNote,
    ]),
  ].join("\n\n");
  downloadBlob(new Blob([content], { type: "text/plain;charset=utf-8" }), "creator-agent-project.txt");
}

function CreatorAgentPage() {
  const [game, setGame] = useState("Honor of Kings Global");
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("မြန်မာ Gaming ပရိသတ်");
  const [platform, setPlatform] = useState<ContentPackageInput["platform"]>("tiktok");
  const [duration, setDuration] = useState<ContentPackageInput["duration"]>("60");
  const [tone, setTone] = useState<ContentPackageInput["tone"]>("competitive");
  const [language, setLanguage] = useState<ContentPackageInput["language"]>("my");
  const [autoVoice, setAutoVoice] = useState(true);
  const [steps, setSteps] = useState<AgentStep[]>(initialSteps);
  const [running, setRunning] = useState(false);
  const [projects, setProjects] = useState<CreatorAgentProject[]>([]);
  const [activeProject, setActiveProject] = useState<CreatorAgentProject | null>(null);
  const [error, setError] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [automationEnabled, setAutomationEnabled] = useState(false);
  const [automationBusy, setAutomationBusy] = useState(false);
  const [automationTasks, setAutomationTasks] = useState<Array<{
    id: string;
    status: "queued" | "running" | "completed" | "failed" | "cancelled";
    error: string | null;
    created_at: string;
    completed_at: string | null;
  }>>([]);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const preferences = getCreatorPreferences();
    setGame(preferences.game || "Honor of Kings Global");
    setTone(preferences.tone);
    setLanguage(preferences.language);

    let cancelled = false;
    const hydrate = async () => {
      try {
        const [automation, taskHistory] = await Promise.all([
          loadCreatorAgentAutomation(),
          loadCreatorAgentTaskHistory(),
        ]);
        if (!cancelled) {
          if (automation) {
            setAutomationEnabled(automation.enabled);
            setGame(automation.game);
            setTopic(automation.topic);
            setAudience(automation.audience);
            setPlatform(automation.platform);
            setDuration(automation.duration);
            setTone(automation.tone);
            setLanguage(automation.language);
          }
          setAutomationTasks(taskHistory);
        }
      } catch {
        // Automation requires a signed-in account; local Creator Agent remains available.
      }
      let localProjects: CreatorAgentProject[] = [];
      try {
        localProjects = await loadCreatorAgentProjects();
      } catch (cause) {
        setStorageNotice(cause instanceof Error ? cause.message : "Local project history ကို ဖတ်မရပါ။");
      }

      if (localProjects.length === 0) {
        try {
          const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) ?? "[]") as Array<{
            id?: string; createdAt?: string; input?: ContentPackageInput; items?: ContentPackageItem[];
          }>;
          if (Array.isArray(legacy)) {
            const migrated = legacy.filter((item) =>
              typeof item.id === "string" && typeof item.createdAt === "string" &&
              item.input && Array.isArray(item.items) && item.items.length === 5,
            ).map((item): CreatorAgentProject => ({
              id: item.id as string,
              createdAt: item.createdAt as string,
              input: item.input as ContentPackageInput,
              planIdeas: (item.items as ContentPackageItem[]).map((entry) => entry.concept),
              items: item.items as ContentPackageItem[],
              qualityScore: 80,
              qualityIssues: [],
              aiReview: null,
              voiceStatus: "skipped",
              voiceMessage: "အရင် Version မှ Project ဖြစ်သည်။",
            }));
            for (const project of migrated) {
              try { await saveCreatorAgentProject(project); } catch { break; }
            }
            localProjects = migrated;
          }
        } catch {
          // Ignore malformed legacy browser data and keep the new project store usable.
        }
      }

      let cloudProjects: CreatorAgentProject[] = [];
      try {
        cloudProjects = await loadCreatorAgentCloudProjects();
      } catch {
        // Cloud sync is optional when the user is not signed in or the network is unavailable.
      }

      const merged = new Map<string, CreatorAgentProject>();
      for (const project of cloudProjects) merged.set(project.id, project);
      for (const project of localProjects) merged.set(project.id, project);
      const combined = [...merged.values()].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
      if (cancelled) return;
      setProjects(combined);
      for (const project of cloudProjects) {
        if (!localProjects.some((local) => local.id === project.id)) {
          try {
            const thumbnailBlob = await createThumbnailBlob(project.input.game, project.items[0]);
            await saveCreatorAgentProject({ ...project, thumbnailBlob });
          } catch {
            // Keep cloud content accessible even when local media storage is unavailable.
          }
        }
      }
      if (combined.length > 0 && !cancelled) setStorageNotice("Project History ကို Browser Storage နှင့် ရနိုင်ပါက Cloud Account မှ ပြန်လည်ရယူထားပါသည်။");
    };
    void hydrate();
    return () => { cancelled = true; };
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
    setStorageNotice("");
    setActiveProject(null);
    setSteps(initialSteps());

    try {
      const input: ContentPackageInput = {
        game: game.trim(),
        topic: topic.trim(),
        audience: audience.trim(),
        platform,
        duration,
        tone,
        language,
      };

      updateStep("brief", "running");
      if (input.game.length > 100 || input.topic.length > 240 || input.audience.length > 160) {
        throw new Error("Game၊ Topic သို့မဟုတ် Audience စာသားသည် သတ်မှတ်ထားသော အရှည်ထက် ကျော်နေပါသည်။");
      }
      updateStep("brief", "complete", "Brief အချက်အလက်များ မှန်ကန်ပါသည်။");

      updateStep("plan", "running");
      const planIdeas = [
        `အဓိက ရည်ရွယ်ချက် — ${input.topic}`,
        `ပရိသတ် — ${input.audience || "Gaming viewers"} အတွက် ${input.duration} စက္ကန့် ${input.platform} Video`,
        "Hook၊ အဓိကအကြောင်းအရာ၊ Recording Sequence၊ Payoff နဲ့ CTA ကို အစီအစဉ်တကျ တည်ဆောက်မည်။",
        "Game-specific အချက်အလက်များကို Search Evidence ရှိမှသာ အတည်ပြုမည်။ မရှိပါက In-game Check အဖြစ် ဖော်ပြမည်။",
        "Script၊ Caption၊ Hashtag၊ Thumbnail Text နှင့် Voice Over ကို တစ်ဆက်တည်း ပြင်ဆင်မည်။",
      ];
      updateStep("plan", "complete", "Agent က Deliverable ၅ မျိုးနှင့် QA အဆင့်များကို စီမံပြီးပါပြီ။");

      updateStep("create", "running", "AI Content Engine က Game-specific Search ကို ဖွင့်ထားပါက အသုံးပြုပြီး Package ၅ ခု ဖန်တီးနေပါတယ်။");
      let items = await generateContentPackage(input, controller.signal);
      if (controller.signal.aborted) return;

      updateStep("qa", "running", "Package အားလုံးကို စစ်ဆေးနေပါတယ်။");
      let quality = reviewCreatorPackages(items, input);
      if (!quality.passed) {
        const repairNotes = quality.issues.slice(0, 20)
          .map((issue) => `Package ${issue.packageIndex}, ${issue.field}: ${issue.message}`)
          .join("\n");
        updateStep("qa", "running", "QA တွေ့ရှိချက်များကို အသုံးပြုပြီး တစ်ကြိမ်သာ ပြန်ပြင်နေပါတယ်။");
        items = await generateContentPackage(input, controller.signal, repairNotes);
        if (controller.signal.aborted) return;
        quality = reviewCreatorPackages(items, input);
      }
      if (!quality.passed) {
        const details = quality.issues.slice(0, 5).map((issue) => `#${issue.packageIndex} ${issue.field}`).join(", ");
        throw new Error(`Quality Check မအောင်မြင်ပါ။ ပြန်လည်ဖန်တီးပြီးနောက်လည်း ပြဿနာရှိနေသည်: ${details}`);
      }
      updateStep("create", "complete", "Content Package ၅ ခု ဖန်တီးပြီးပါပြီ။");
      let aiReview: CreatorAgentScriptReview | null = null;
      try {
        updateStep("qa", "running", "Script ၅ ခုကို Gemini ဖြင့် Grammar၊ Naturalness၊ Repetition နဲ့ Factual Risk စစ်ဆေးနေပါတယ်။");
        aiReview = await reviewCreatorScripts(items, input.language, controller.signal);
        if (controller.signal.aborted) return;
        const errorCount = aiReview.findings.filter((finding) => finding.severity === "error").length;
        const warningCount = aiReview.findings.filter((finding) => finding.severity === "warning").length;
        updateStep("qa", aiReview.overall === "ready" ? "complete" : "warning",
          `Structure QA ${quality.score}/100 · AI Review ${aiReview.overall} · ${errorCount} errors / ${warningCount} warnings. ${aiReview.summary}`);
      } catch (cause) {
        if (controller.signal.aborted) return;
        const message = cause instanceof Error ? cause.message : "AI Script Review မရရှိပါ။";
        updateStep("qa", "warning", `Structure QA ${quality.score}/100 အောင်မြင်သည်။ AI Review မရရှိပါ: ${message}`);
      }

      let audioBlob: Blob | undefined;
      let voiceStatus: CreatorAgentProject["voiceStatus"] = autoVoice ? "unavailable" : "skipped";
      let voiceMessage = autoVoice ? "Voice Over ထုတ်လုပ်မှုကို စတင်မည်။" : "Auto Voice Over ကို ပိတ်ထားသည်။";
      if (autoVoice) {
        updateStep("voice", "running");
        try {
          audioBlob = await generateVoiceover(items[0].script, controller.signal);
          if (controller.signal.aborted) return;
          voiceStatus = "generated";
          voiceMessage = "ပထမဆုံး Content Script အတွက် WAV Voice Over ထုတ်ပြီးပါပြီ။";
          updateStep("voice", "complete", voiceMessage);
        } catch (cause) {
          if (controller.signal.aborted) return;
          voiceMessage = cause instanceof Error ? cause.message : "Voice Over ထုတ်မရပါ။";
          updateStep("voice", "warning", voiceMessage);
        }
      } else {
        updateStep("voice", "warning", voiceMessage);
      }

      updateStep("thumbnail", "running");
      const thumbnailBlob = await createThumbnailBlob(input.game, items[0]);
      if (controller.signal.aborted) return;
      updateStep("thumbnail", "complete", "1280×720 PNG Thumbnail Design ကို API မသုံးဘဲ ဖန်တီးပြီးပါပြီ။");

      const project: CreatorAgentProject = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        input,
        planIdeas,
        items,
        qualityScore: quality.score,
        qualityIssues: quality.issues,
        aiReview,
        audioBlob,
        thumbnailBlob,
        voiceStatus,
        voiceMessage,
      };

      updateStep("save", "running");
      try {
        await saveCreatorAgentProject(project);
        setStorageNotice("Project ကို ဒီ Browser ၏ IndexedDB ထဲတွင် သိမ်းပြီးပါပြီ။ Project အရေအတွက်အတွက် App က ထပ်မံကန့်သတ်မထားပါ။");
      } catch (cause) {
        setStorageNotice(cause instanceof Error ? cause.message : "Browser Storage ထဲသို့ သိမ်းမရပါ။");
      }

      let cloudSaved = false;
      try {
        await saveCreatorAgentCloudProject(project);
        cloudSaved = true;
      } catch {
        // Local-first operation remains usable without an authenticated Supabase session.
      }

      setProjects((current) => [project, ...current.filter((item) => item.id !== project.id)]);
      setActiveProject(project);
      updateStep("save", "complete", cloudSaved
        ? "Browser ထဲတွင် သိမ်းပြီး Cloud Account သို့ Sync လုပ်ပြီးပါပြီ။"
        : "Browser ထဲတွင် သိမ်းပြီးပါပြီ။ Cloud Sync အတွက် App Account ဝင်ထားရန် လိုအပ်နိုင်ပါသည်။");
      toast.success("Creator Agent အလုပ်ပြီးပါပြီ။");
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        setError("လုပ်ဆောင်မှုကို ရပ်လိုက်ပါပြီ။");
        setSteps((current) => current.map((step) => step.state === "running"
          ? { ...step, state: "pending", detail: "အသုံးပြုသူက ရပ်ဆိုင်းခဲ့သည်။" }
          : step));
      } else {
        const message = cause instanceof Error ? cause.message : "မသိရှိသော Error ဖြစ်ပွားခဲ့သည်။";
        setError(message);
        setSteps((current) => current.map((step) => step.state === "running"
          ? { ...step, state: "failed", detail: message }
          : step));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  };

  const stopAgent = () => abortRef.current?.abort();

  const toggleAutomation = async (enabled: boolean) => {
    setAutomationBusy(true);
    try {
      await saveCreatorAgentAutomation({
        data: { enabled, game, topic, audience, platform, duration, tone, language },
      });
      setAutomationEnabled(enabled);
      const history = await loadCreatorAgentTaskHistory();
      setAutomationTasks(history);
      toast.success(enabled
        ? "နေ့စဉ် Autonomous Creator Agent ကို ဖွင့်ပြီးပါပြီ။"
        : "Autonomous Creator Agent ကို ပိတ်ပြီးပါပြီ။");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Automation setting ကို သိမ်းမရပါ။");
    } finally {
      setAutomationBusy(false);
    }
  };

  const copyScript = async (script: string) => {
    try {
      await navigator.clipboard.writeText(script);
      toast.success("Script ကူးယူပြီးပါပြီ။");
    } catch {
      toast.error("Clipboard သို့ ကူးယူ၍ မရပါ။");
    }
  };

  const removeProject = async (project: CreatorAgentProject) => {
    try {
      await deleteCreatorAgentProject(project.id);
      try { await deleteCreatorAgentCloudProject(project.id); } catch {
        setStorageNotice("Browser မှ ဖျက်ပြီးပါပြီ။ Cloud Copy ကို ဖျက်ရန် Account ဝင်ထားရန် လိုအပ်နိုင်ပါသည်။");
      }
      setProjects((current) => current.filter((item) => item.id !== project.id));
      if (activeProject?.id === project.id) setActiveProject(null);
      toast.success("Project ကို ဖျက်ပြီးပါပြီ။");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Project ဖျက်မရပါ။");
    }
  };

  const activeItems = activeProject?.items ?? [];
  const thumbnailUrl = useMemo(
    () => activeProject?.thumbnailBlob ? URL.createObjectURL(activeProject.thumbnailBlob) : "",
    [activeProject],
  );
  const audioUrl = useMemo(
    () => activeProject?.audioBlob ? URL.createObjectURL(activeProject.audioBlob) : "",
    [activeProject],
  );
  useEffect(() => () => {
    if (thumbnailUrl) URL.revokeObjectURL(thumbnailUrl);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [thumbnailUrl, audioUrl]);

  return (
    <div className="space-y-5 pb-8">
      <PageHeader title="Creator AI Agent" desc="Gaming Content Package၊ QA၊ Voice Over နဲ့ Thumbnail Design ကို အဆင့်လိုက် အလိုအလျောက် လုပ်ဆောင်ပေးမယ့် Creator Workflow။" />

      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Bot className="h-6 w-6" /></div>
          <div className="min-w-0 flex-1">
            <p className="font-bold">Agent အလုပ်အပ်ရန်</p>
            <p className="text-xs text-muted-foreground">Brief ဖြည့်ပြီး Start နှိပ်ပါ။ Content ထုတ်လုပ်ခြင်း၊ QA နဲ့ Deliverable များကို Agent က ဆက်လုပ်ပါမယ်။</p>
          </div>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">CREATOR WORKFLOW</span>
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

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={language === "my"} onChange={(event) => setLanguage(event.target.checked ? "my" : "en")} disabled={running} />
            မြန်မာဘာသာဖြင့် ဖန်တီးမည်
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={autoVoice} onChange={(event) => setAutoVoice(event.target.checked)} disabled={running} />
            Voice Over ကို အလိုအလျောက် ထုတ်မည်
          </label>
        </div>

        <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={automationEnabled}
              disabled={automationBusy || running}
              onChange={(event) => void toggleAutomation(event.target.checked)}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">နေ့စဉ် Autonomous Creator Agent ဖွင့်မည်</span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                ဖွင့်ထားလျှင် သတ်မှတ်ထားသော Creator Brief ကို အသုံးပြုပြီး Backend Scheduler က တစ်နေ့တစ်ကြိမ် Content Package ၅ ခု ဖန်တီးရန် Task တင်မည်။ Topic မဖြည့်ထားလျှင် Agent က အရင် Project များနှင့် မတူသော Content Idea ကို ရွေးမည်။ Publish ကို အလိုအလျောက် မလုပ်ပါ။
              </span>
            </span>
            {automationBusy && <LoaderCircle className="h-4 w-4 animate-spin" />}
          </label>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            မှတ်ချက် — Background အလုပ်လုပ်ရန် Cloudflare Worker တွင် Scheduled Trigger ဖွင့်ထားရမည်။ Repository ထဲမှ Trigger အချိန်ဇယားကို အတည်မပြုနိုင်သေးပါ။
          </p>
          {automationTasks.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-border pt-3">
              <p className="text-xs font-semibold">နောက်ဆုံး Automation Tasks</p>
              {automationTasks.slice(0, 3).map((task) => (
                <div key={task.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">{task.status.toUpperCase()}</span>
                  <span className="text-muted-foreground">{new Date(task.created_at).toLocaleString()}</span>
                  {task.error && <span className="w-full text-destructive">{task.error}</span>}
                </div>
              ))}
            </div>
          )}
        </div>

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
        {storageNotice && <p className="rounded-lg border border-border p-3 text-xs leading-5 text-muted-foreground">{storageNotice}</p>}
        <p className="text-xs leading-5 text-muted-foreground">
          Free-tier စည်းမျဉ်း — Creator Agent အတွက် App-level နေ့စဉ်/လစဉ် AI quota cap မထားပါ။ Anonymous အသုံးပြုမှုတွင် abuse ကာကွယ်ရန် ၁၀ requests/minute burst limit ကိုသာ ဆက်ထားပြီး Gemini Provider ၏ Free Quota၊ Rate Limit၊ Cloudflare/Supabase Storage Quota နဲ့ Browser Storage Capacity တို့ကိုတော့ ကျော်လွန်၍ မရပါ။ Web Research သည် Server တွင် WEB_SEARCH_ENABLED နှင့် Search Provider Secret ဖွင့်ထားမှသာ အလုပ်လုပ်မည်။ Thumbnail သည် API မလိုသော Design Template ဖြစ်ပြီး AI artwork မဟုတ်ပါ။ Structure QA သည် ဖွဲ့စည်းပုံ/Duration စစ်ဆေးချက်ဖြစ်သည်။ AI Script Review သည် အထောက်အထားရှိသော စာသားပြဿနာများနှင့် စစ်ဆေးရန်လိုသော Game Fact များကို ဖော်ပြပေးသော်လည်း အမှားကင်းကြောင်း အာမခံခြင်း မဟုတ်ပါ။
        </p>
      </section>

      {activeProject && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">ဖန်တီးပြီးသော Content</h2>
              <p className="text-xs text-muted-foreground">{activeItems.length} Packages · Structure QA {activeProject.qualityScore}/100</p>
            </div>
            <button type="button" className="btn btn-outline min-h-10" onClick={() => exportProject(activeProject)}><Download className="h-4 w-4" /> Export TXT</button>
          </div>

          {thumbnailUrl && (
            <div className="panel space-y-2 p-3">
              <img src={thumbnailUrl} alt="Creator Agent generated thumbnail design" className="w-full rounded-lg" />
              <button type="button" className="btn btn-outline min-h-10" onClick={() => activeProject.thumbnailBlob && downloadBlob(activeProject.thumbnailBlob, "creator-agent-thumbnail.png")}>
                <Download className="h-4 w-4" /> Thumbnail PNG
              </button>
            </div>
          )}

          {activeProject.aiReview && (
            <div className="panel space-y-2 p-3">
              <p className="text-sm font-semibold">AI Script Review · {activeProject.aiReview.overall.toUpperCase()}</p>
              <p className="text-xs leading-5 text-muted-foreground">{activeProject.aiReview.summary}</p>
              {activeProject.aiReview.findings.length > 0 && (
                <ul className="space-y-2">
                  {activeProject.aiReview.findings.map((finding, index) => (
                    <li key={`review-${index}`} className="rounded-lg border border-border p-2 text-xs">
                      <p className="font-semibold">{finding.severity.toUpperCase()} · {finding.category}</p>
                      <p className="mt-1">"{finding.evidence}"</p>
                      <p className="mt-1 text-muted-foreground">{finding.explanation}</p>
                      <p className="mt-1 text-muted-foreground">အကြံပြုချက်: {finding.recommendation}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {audioUrl && (
            <div className="panel flex flex-wrap items-center gap-3 p-3">
              <Volume2 className="h-5 w-5 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Voice Over · Kore</p>
                <audio controls src={audioUrl} className="mt-2 w-full" />
              </div>
              <button type="button" className="btn btn-outline min-h-10" onClick={() => activeProject.audioBlob && downloadBlob(activeProject.audioBlob, "creator-agent-voiceover.wav")}><Download className="h-4 w-4" /> WAV</button>
            </div>
          )}
          {!audioUrl && activeProject.voiceMessage && <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">Voice Over: {activeProject.voiceMessage}</p>}

          <div className="grid gap-3 xl:grid-cols-2">
            {activeItems.map((item, index) => (
              <article key={`${activeProject.id}-${index}`} className="panel space-y-3 p-4">
                <div>
                  <p className="text-[10px] font-bold tracking-wider text-primary">CONTENT {String(index + 1).padStart(2, "0")} · {item.format}</p>
                  <h3 className="mt-1 font-bold">{item.title}</h3>
                </div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3"><p className="text-[10px] font-bold text-primary">HOOK</p><p className="mt-1 text-sm leading-6">{item.hook}</p></div>
                <details className="rounded-lg border border-border p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Script ကြည့်ရန်</summary>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-7">{item.script}</p>
                  <button type="button" className="btn btn-ghost mt-2 min-h-9" onClick={() => void copyScript(item.script)}><Copy className="h-4 w-4" /> Script ကူးရန်</button>
                </details>
                <div><p className="text-[10px] font-bold text-primary">CAPTION</p><p className="mt-1 text-sm">{item.caption}</p></div>
                <p className="text-xs text-muted-foreground">{item.hashtags.join(" ")}</p>
                <p className="text-xs leading-5 text-muted-foreground">Accuracy: {item.accuracyNote || "အထူးစစ်ဆေးရန် မရှိပါ။"}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="panel space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-bold">Project History</h2><p className="text-xs text-muted-foreground">{projects.length} Projects · Browser Storage နှင့် Account Sync</p></div>
          <span className="text-xs text-muted-foreground">App သတ်မှတ်ထားသော Project Count Cap မရှိ</span>
        </div>
        {projects.length === 0
          ? <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">ဖန်တီးထားတဲ့ Project မရှိသေးပါ။</p>
          : projects.map((project) => (
            <div key={project.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{project.input.game} · {project.input.topic}</p>
                <p className="mt-1 text-xs text-muted-foreground">{new Date(project.createdAt).toLocaleString()} · {project.items.length} packages · Structure QA {project.qualityScore}/100</p>
              </div>
              <button type="button" className="btn btn-outline min-h-9" onClick={() => setActiveProject(project)}><Save className="h-4 w-4" /> ဖွင့်ရန်</button>
              <button type="button" className="btn btn-ghost min-h-9" onClick={() => exportProject(project)}><Download className="h-4 w-4" /> Export</button>
              <button type="button" className="btn btn-ghost min-h-9 text-destructive" onClick={() => void removeProject(project)} aria-label="Delete project"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
      </section>
    </div>
  );
}
