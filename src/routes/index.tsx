import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { nav } from "@/components/app/nav";
import {
  ArrowRight, ArrowUpRight, AudioLines, BookOpen, BrainCircuit, Captions, Check, CheckCircle2, Copy,
  Facebook, Gamepad2, Lightbulb, RefreshCw, ShieldCheck, Sparkles, Bot, Workflow, ClipboardList, ExternalLink,
  Target, Trash2, WandSparkles, Zap,
} from "lucide-react";
import { seo, useUiLanguage, NeonLoading } from "@/components/app/ui";
import { getHomeGameSpotlight, type HomeGameSpotlightItem } from "@/lib/services";
import {
  buildAgentTaskContractMarkdown,
  buildAutonomousCliCommand,
  buildAutonomousGoalStages,
  buildGitHubNewIssueUrl,
  buildLocalAgentPlan,
  deleteLocalAgentTask,
  evaluateAgentReadiness,
  loadLocalAgentTasks,
  QUICK_AGENT_TASK_PRESETS,
  saveLocalAgentTask,
  toggleLocalAgentTaskCompleted,
  type LocalAgentPlanReport,
  type QueueOverview,
  type ServerExecutionReport,
} from "@/lib/agent-team-local";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content ဖန်တီးရေး Dashboard"),
  component: Home,
});

const HERO_ARTWORK_SLIDES = [
  "https://raw.githubusercontent.com/Sparkies01/Splash/main/Nana/Mistbender%20Nana.png",
  "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crystal_maiden.png",
  "https://game.gtimg.cn/images/yxzj/img201606/heroimg/142/142-bigskin-1.jpg",
  "https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg",
];

function CrossfadeHeroArtwork() {
  const [layers, setLayers] = useState<[string, string]>([HERO_ARTWORK_SLIDES[0], HERO_ARTWORK_SLIDES[1]]);
  const [activeLayer, setActiveLayer] = useState(0);
  useEffect(() => {
    let nextSlide = 2;
    let activeSlot = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const nextUrl = HERO_ARTWORK_SLIDES[nextSlide % HERO_ARTWORK_SLIDES.length];
      const preload = new Image();
      preload.onload = () => {
        const nextSlot = 1 - activeSlot;
        setLayers((current) => {
          const updated: [string, string] = [...current];
          updated[nextSlot] = nextUrl;
          return updated;
        });
        window.requestAnimationFrame(() => setActiveLayer(nextSlot));
        activeSlot = nextSlot;
        nextSlide += 1;
      };
      preload.onerror = () => { nextSlide += 1; };
      preload.src = nextUrl;
    }, 8500);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {layers.map((src, index) => (
        <img key={index} src={src} alt="" decoding="async" fetchPriority={index === 0 ? "high" : "auto"} loading={index === 0 ? "eager" : "lazy"} className={"hero-artwork-layer absolute inset-0 h-full w-full object-cover object-[center_28%] " + (activeLayer === index ? "is-active" : "")} />
      ))}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(2,6,23,.98)_0%,rgba(2,6,23,.88)_35%,rgba(2,6,23,.38)_72%,rgba(2,6,23,.2)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(2,6,23,.86),transparent_52%)]" />
      <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-primary/15 blur-3xl" />
    </div>
  );
}

const TOOL_CARDS = [
  { to: "/ideas" as const, icon: WandSparkles, number: "01", titleMy: "Gaming Creator Studio", titleEn: "Gaming Creator Studio", descMy: "Idea၊ Script၊ Caption နဲ့ Hashtag ကို Project တစ်ခုတည်းမှာ ဖန်တီးပါ။", descEn: "Turn one gaming topic into ideas, scripts, captions, and hashtags.", iconTone: "text-lime-300" },
  { to: "/voiceover" as const, icon: AudioLines, number: "02", titleMy: "AI Voice-over Studio", titleEn: "AI Voice-over Studio", descMy: "မြန်မာနဲ့ English Script များကို AI အသံအဖြစ် ပြောင်းပါ။", descEn: "Write bilingual gaming scripts and turn them into AI narration.", iconTone: "text-emerald-300" },
  { to: "/subtitle-studio" as const, icon: Captions, number: "03", titleMy: "AI Subtitle Studio", titleEn: "AI Subtitle Studio", descMy: "Video ပေါ်က စာတန်းအဟောင်းဖုံးပြီး AI Subtitle အသစ်ထုတ်ပါ။", descEn: "Cover burned-in captions, translate speech, and export subtitled videos.", iconTone: "text-amber-300" },
  { to: "/encyclopedia" as const, icon: BookOpen, number: "04", titleMy: "Hero Encyclopedia", titleEn: "Hero Encyclopedia", descMy: "Game မျိုးစုံက Hero နဲ့ Character အချက်အလက်တွေကို ရှာဖွေပါ။", descEn: "Explore heroes, characters, and game knowledge.", iconTone: "text-cyan-300" },
  { to: "/ai-learning-memory" as const, icon: BrainCircuit, number: "07", titleMy: "AI Learning Memory", titleEn: "AI Learning Memory", descMy: "App ရဲ့ AI learning memory နဲ့ တိုးတက်မှုဆိုင်ရာ အချက်အလက်များကို ကြည့်ပါ။", descEn: "Review the app's AI learning memory and improvement signals.", iconTone: "text-rose-300" },
];


type AgentTaskReport = {
  number: number; title: string; status: string; detail: string;
  createdAt: string; updatedAt: string; issueUrl: string; pullRequestUrl: string | null;
  taskId: string; runId: string | null; attemptCount: number;
};

type AgentTasksApiResponse = {
  tasks?: AgentTaskReport[];
  queue?: QueueOverview | null;
  githubConfigured?: boolean;
  signedIn?: boolean;
  notice?: string;
  error?: string;
};

export function AgentTaskCenter() {
  const lang = useUiLanguage();
  const en = lang === "en";
  const [taskText, setTaskText] = useState("");
  const [tasks, setTasks] = useState<AgentTaskReport[]>([]);
  const [localTasks, setLocalTasks] = useState<LocalAgentPlanReport[]>([]);
  const [queue, setQueue] = useState<QueueOverview | null>(null);
  const [queueFilter, setQueueFilter] = useState<"all" | "queued" | "completed" | "blocked">("all");
  const [copiedPlanId, setCopiedPlanId] = useState<string | null>(null);
  const [githubConfigured, setGithubConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setLocalTasks(loadLocalAgentTasks());
  }, []);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const endpoint = token ? "/api/agent-tasks" : "/api/agent-tasks?scope=queue";
      const response = await fetch(
        endpoint,
        token ? { headers: { Authorization: "Bearer " + token } } : undefined,
      );
      const payload = await response.json() as AgentTasksApiResponse;
      if (!response.ok) {
        if (payload.queue) setQueue(payload.queue);
        setGithubConfigured(Boolean(payload.githubConfigured));
        setSignedIn(Boolean(payload.signedIn));
        throw new Error(payload.error || "Task အခြေအနေကို ဖတ်မရပါ။");
      }
      setSignedIn(Boolean(token));
      setGithubConfigured(Boolean(payload.githubConfigured));
      setQueue(payload.queue ?? null);
      setTasks(payload.tasks ?? []);
      setMessage(payload.notice ?? "");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Task အခြေအနေကို ဖတ်မရပါ။");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadTasks(); }, [loadTasks]);

  const runLocalTask = async () => {
    const cleanedTask = taskText.trim();
    if (cleanedTask.length < 5 || sending) return;
    setSending(true);
    setMessage("");
    try {
      const report = buildLocalAgentPlan(cleanedTask, lang === "en" ? "en" : "my");
      let execution: ServerExecutionReport | null = null;
      try {
        const response = await fetch("/api/agent-tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "workspace-run", task: cleanedTask }),
        });
        const payload = await response.json() as { execution?: ServerExecutionReport; error?: string };
        if (!response.ok && payload.error) {
          throw new Error(payload.error);
        }
        if (payload.execution) {
          execution = payload.execution;
          if (execution.matchedFiles.length > 0) {
            report.targetFiles = execution.matchedFiles.slice(0, 5);
          }
        }
      } catch (serverError) {
        if (serverError instanceof Error && /API key|Task ကို/i.test(serverError.message)) {
          throw serverError;
        }
      }

      const finalReport: LocalAgentPlanReport = { ...report, execution };
      const updated = saveLocalAgentTask(finalReport);
      setLocalTasks(updated);
      setTaskText("");
      setMessage(
        execution?.ranOnServer
          ? (en
              ? `Local Agent Plan created and scanned ${execution.auditedRoutes} routes (${execution.matchedFiles.length} matching file(s), ${execution.findingsCount} audit note(s)). Tap "Run on GitHub" to execute PR + guarded auto-merge & deploy.`
              : `စစ်ဆေးပြီးပါပြီ — Route ${execution.auditedRoutes} ခု စစ်ဆေးပြီး သက်ဆိုင်ရာ ဖိုင် ${execution.matchedFiles.length} ခု တွေ့ရှိပါတယ်။ "GitHub မှာ Run မည်" ကိုနှိပ်လျှင် Low-risk Task များကို Auto-Merge & Cloudflare Deploy အထိ အလိုအလျောက် ဆက်လုပ်ပေးပါမယ်။`)
          : (en
              ? "Local Agent Plan created (PM, Architect, QA & Security checks ready)."
              : "Local Agent Plan ဖန်တီးပြီးပါပြီ (PM, Architect, QA နှင့် Security Gate စစ်ဆေးချက် အသင့်ဖြစ်ပါပြီ)။"),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Local Agent Plan ဖန်တီး၍ မရပါ။");
    } finally {
      setSending(false);
    }
  };

  const copyContract = async (plan: LocalAgentPlanReport) => {
    const markdown = buildAgentTaskContractMarkdown(plan);
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedPlanId(plan.id);
      setMessage(
        en
          ? "GitHub AGENT_TASK_CONTRACT copied. Paste into an owner-created GitHub Issue to run without planning quota."
          : "GitHub AGENT_TASK_CONTRACT ကို Copy ကူးပြီးပါပြီ။ GitHub Issue ထဲ ထည့်သုံးနိုင်ပါသည်။",
      );
      window.setTimeout(() => setCopiedPlanId((current) => (current === plan.id ? null : current)), 2200);
    } catch {
      setMessage(
        en
          ? "Clipboard permission denied. Select and copy the contract manually."
          : "Clipboard ခွင့်ပြုချက် မရပါ။ စာသားကို ကိုယ်တိုင် Copy ကူးပေးပါ။",
      );
    }
  };

  const copyAutonomousCommand = async (plan: LocalAgentPlanReport) => {
    const command = buildAutonomousCliCommand(plan.taskText);
    try {
      await navigator.clipboard.writeText(command);
      setMessage(
        en
          ? "Autonomous loop CLI command copied. Run it locally to inspect discovered files, tests, and task decomposition."
          : "Autonomous loop CLI command ကို Copy ကူးပြီးပါပြီ။ Terminal မှာ တိုက်ရိုက် run စစ်နိုင်ပါသည်။",
      );
    } catch {
      setMessage(
        en
          ? "Clipboard permission denied. Copy the command manually."
          : "Clipboard ခွင့်ပြုချက် မရပါ။ Command ကို ကိုယ်တိုင် Copy ကူးပေးပါ။",
      );
    }
  };

  const submitTask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending || taskText.trim().length < 5) return;
    if (!signedIn || !githubConfigured) {
      await runLocalTask();
      return;
    }
    setSending(true);
    setMessage("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setSending(false);
        await runLocalTask();
        return;
      }
      const response = await fetch("/api/agent-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ task: taskText.trim() }),
      });
      const payload = await response.json() as { task?: AgentTaskReport; error?: string };
      if (!response.ok || !payload.task) throw new Error(payload.error || "Task ပို့မရပါ။");
      setTasks((current) => [payload.task!, ...current.filter((item) => item.number !== payload.task!.number)]);
      setTaskText("");
      setMessage(en ? "Task sent to your GitHub Agent Team." : "Task ကို GitHub Agent Team ဆီ ပို့ပြီးပါပြီ။");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Task ပို့မရပါ။");
    } finally { setSending(false); }
  };

  const canSendToGitHub = Boolean(signedIn && githubConfigured);
  const readinessChecks = useMemo(() => evaluateAgentReadiness(queue), [queue]);
  const filteredQueueTasks = useMemo(() => {
    if (!queue) return [];
    if (queueFilter === "all") return queue.tasks;
    return queue.tasks.filter((item) => item.status === queueFilter);
  }, [queue, queueFilter]);

  return (
    <section className="esports-panel space-y-4 p-4 sm:p-6" aria-labelledby="agent-task-center-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="esports-kicker">TASK COMMAND & REPORTS</div>
          <h2 id="agent-task-center-heading" className="mt-1 text-lg font-extrabold text-foreground sm:text-xl">{en ? "Give your Agent Team a task" : "Agent Team ကို Task ပေးရန်"}</h2>
          <p className="mt-1 text-xs leading-6 text-muted-foreground">{en ? "Describe one goal. Build an instant local plan anytime, or run end-to-end on GitHub Actions where low-risk QA+Security PRs auto-merge and trigger Cloudflare deployment." : "လိုချင်တဲ့ရလဒ်ကို တစ်ကြောင်းရေးပို့လိုက်ရုံပါ။ Local Plan ကို ချက်ချင်းစစ်နိုင်သလို GitHub Actions မှာ QA+Security အောင်ပြီးသား Low-risk Task များကို Auto-Merge နှင့် Cloudflare Deploy အထိ အလိုအလျောက် ဆက်လုပ်ပေးပါမည်။"}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-semibold">
            <span className={"rounded-full border px-2.5 py-0.5 " + (canSendToGitHub ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : "border-primary/25 bg-primary/10 text-primary")}>
              {canSendToGitHub
                ? (en ? "GitHub Agent Sync Ready" : "GitHub Agent ချိတ်ဆက်မှု အသင့်")
                : (en ? "Local Workspace Mode (No Token Needed)" : "Local Workspace Mode (Token မလိုဘဲ အသုံးပြုနိုင်သည်)")}
            </span>
            {queue && (
              <span className="rounded-full border border-border bg-background/50 px-2.5 py-0.5 text-muted-foreground">
                {en
                  ? `Queue: ${queue.completedTasks}/${queue.totalTasks} done · ${queue.queuedTasks} queued`
                  : `Queue: ${queue.completedTasks}/${queue.totalTasks} ပြီးစီး · ${queue.queuedTasks} ခု စောင့်ဆိုင်း`}
              </span>
            )}
          </div>
        </div>
        <button type="button" onClick={() => void loadTasks()} disabled={loading} className="esports-outline inline-flex min-h-9 items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50">
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} /> {en ? "Refresh" : "အသစ်ပြန်ဖတ်ရန်"}
        </button>
      </div>
      <form onSubmit={submitTask} className="space-y-3">
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-foreground">{en ? "Quick phone presets (tap to fill):" : "ဖုန်းကနေ ၁ ချက်နှိပ်ပြီး အမြန်ရွေးရန် -"}</p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_AGENT_TASK_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setTaskText(en ? preset.taskEn : preset.taskMy)}
                className="rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1.5 text-left text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20"
              >
                {en ? preset.labelEn : preset.labelMy}
              </button>
            ))}
          </div>
        </div>
        <label htmlFor="agent-task-input" className="block text-xs font-bold text-foreground">{en ? "What should the Agent Team do?" : "Agent Team ကို ဘာလုပ်စေချင်ပါသလဲ။"}</label>
        <textarea id="agent-task-input" value={taskText} onChange={(event) => setTaskText(event.target.value)} maxLength={4000} rows={3}
          placeholder={en ? "Example: Improve Voice-over Studio mobile audio export and accessibility." : "ဥပမာ - Voice-over Studio ကို ဖုန်းမှာ သုံးရပိုကောင်းအောင် ပြင်ပေးပါ။"}
          className="field min-h-24 w-full resize-y rounded-xl p-3 text-sm leading-6" disabled={sending} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">{en ? "Do not include passwords, API keys or private credentials." : "Password နဲ့ API Key လျှို့ဝှက်စာသားတွေ မထည့်ပါနဲ့။"} · {taskText.length}/4000</p>
          <div className="flex flex-wrap items-center gap-2">
            {canSendToGitHub && (
              <button type="button" onClick={() => void runLocalTask()} disabled={sending || taskText.trim().length < 5} className="esports-outline inline-flex min-h-11 items-center justify-center gap-2 px-4 py-3 text-xs font-bold text-foreground disabled:cursor-not-allowed disabled:opacity-50">
                <ShieldCheck className="h-4 w-4 text-primary" /> {en ? "Local Plan" : "Plan အရင်ကြည့်မည်"}
              </button>
            )}
            <button type="submit" disabled={sending || taskText.trim().length < 5} className="esports-action inline-flex min-h-11 items-center justify-center gap-2 px-5 py-3 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50">
              <Bot className="h-4 w-4" /> {sending
                ? (en ? "Sending..." : "ပို့နေသည်...")
                : canSendToGitHub
                  ? (en ? "Send to GitHub Agents" : "GitHub Agent ဆီ ပို့မည်")
                  : (en ? "Create Local Agent Plan" : "Agent Plan ဖန်တီးမည်")}
            </button>
          </div>
        </div>
      </form>
      {message && <p role="status" className="rounded-lg border border-border bg-background/50 p-3 text-xs text-foreground">{message}</p>}

      {localTasks.length > 0 && (
        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-foreground">{en ? "Local Agent Team Plans" : "Local Agent Team Plan များ"}</h3>
            <span className="text-[10px] text-muted-foreground">{localTasks.length} {en ? "saved locally" : "ခု သိမ်းထားသည်"}</span>
          </div>
          <div className="space-y-2">
            {localTasks.map((plan) => (
              <article key={plan.id} className="rounded-xl border border-border bg-background/40 p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-bold text-foreground">{plan.title}</h4>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{plan.pmGoal}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={"rounded-full border px-2.5 py-1 text-[10px] font-semibold " + (plan.status === "completed" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : plan.risk === "high" ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : "border-primary/20 bg-primary/10 text-primary")}>
                      {plan.status === "completed"
                        ? (en ? "Completed" : "ပြီးစီး")
                        : plan.readOnlyProtected
                          ? (en ? "Read-Only Protected" : "Read-Only ကာကွယ်ထား")
                          : plan.status === "owner_review"
                            ? (en ? "Owner Review Required" : "Owner Review လိုအပ်")
                            : (en ? "Ready · " + plan.risk.toUpperCase() : "အသင့် · " + plan.risk.toUpperCase())}
                    </span>
                    <a
                      href={buildGitHubNewIssueUrl(plan)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="esports-action inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {en ? "Run on GitHub" : "GitHub မှာ Run မည်"}
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyContract(plan)}
                      className="esports-outline inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-semibold text-foreground"
                    >
                      {copiedPlanId === plan.id ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                      {copiedPlanId === plan.id ? (en ? "Copied" : "Copy ပြီး") : (en ? "Copy Contract" : "စာသားကူးမည်")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalTasks(toggleLocalAgentTaskCompleted(plan.id))}
                      className="esports-outline px-2.5 py-1.5 text-[10px] font-semibold text-foreground"
                    >
                      {plan.status === "completed" ? (en ? "Reopen" : "ပြန်ဖွင့်") : (en ? "Mark done" : "ပြီးစီးမှတ်")}
                    </button>
                    <button
                      type="button"
                      aria-label={en ? "Delete local plan" : "Local plan ဖျက်ရန်"}
                      onClick={() => setLocalTasks(deleteLocalAgentTask(plan.id))}
                      className="esports-outline p-1.5 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {buildAutonomousGoalStages(plan, en ? "en" : "my").map((stage) => (
                    <div key={stage.id} className={"rounded-lg border px-2 py-1.5 text-[10px] " + (stage.status === "ready" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : stage.status === "gated" ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : "border-border/70 bg-background/40 text-muted-foreground")}>
                      <p className="font-bold text-foreground">{stage.step}. {stage.label}</p>
                      <p className="mt-0.5 leading-4">{stage.detail}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-2 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
                  <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                    <p className="font-bold text-foreground">{en ? "Scope & Safety" : "လုပ်ဆောင်မည့်အပိုင်း နှင့် လုံခြုံရေး"}</p>
                    <p className="mt-1 leading-5">{plan.architectNotes}</p>
                  </div>
                  <div className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                    <p className="font-bold text-foreground">{en ? "Security & QA Gate" : "စစ်ဆေးမှုအခြေအနေ"}</p>
                    <p className="mt-1 leading-5">{plan.securityGate}</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {plan.acceptanceCriteria.slice(0, 2).map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </div>
                </div>
                {plan.execution?.ranOnServer && (
                  <div className="mt-2 rounded-lg border border-emerald-400/25 bg-emerald-400/5 p-2.5 text-[11px]">
                    <p className="font-bold text-emerald-300">
                      {en
                        ? `Live Server Scan: ${plan.execution.auditedRoutes} routes audited · ${plan.execution.matchedFiles.length} file(s) & ${plan.execution.matchedTests.length} test(s) matched`
                        : `Server မှ တကယ်စစ်ဆေးပြီး — Route ${plan.execution.auditedRoutes} ခု စစ်ပြီး · သက်ဆိုင်ရာ ဖိုင် ${plan.execution.matchedFiles.length} ခု တွေ့ရှိ`}
                    </p>
                    {plan.execution.topFindings.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[10px] text-muted-foreground">
                        {plan.execution.topFindings.slice(0, 2).map((finding) => (
                          <li key={finding.file + finding.summary}>• [{finding.severity}] {finding.file}: {finding.summary}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <details className="mt-2 rounded-lg border border-border/60 bg-background/30 px-2.5 py-1.5 text-[10px] text-muted-foreground">
                  <summary className="cursor-pointer font-semibold text-foreground/85">{en ? "Technical details & CLI" : "နည်းပညာအသေးစိတ် (Developer များအတွက်)"}</summary>
                  <p className="mt-1.5 font-mono text-primary">{plan.targetFiles.join(", ")}</p>
                  <button
                    type="button"
                    onClick={() => void copyAutonomousCommand(plan)}
                    className="esports-outline mt-2 inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold text-foreground"
                  >
                    <Workflow className="h-3 w-3 text-primary" />
                    {en ? "Copy CLI" : "CLI Command ကူးမည်"}
                  </button>
                </details>
              </article>
            ))}
          </div>
        </div>
      )}

      {canSendToGitHub && (
        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-foreground">{en ? "GitHub task progress reports" : "GitHub Task တိုးတက်မှု အစီရင်ခံစာများ"}</h3>
            <span className="text-[10px] text-muted-foreground">{tasks.length} {en ? "recent tasks" : "ခု"}</span>
          </div>
          {loading ? <NeonLoading variant="agent" label={en ? "Loading Agent reports..." : "Agent အစီရင်ခံစာများ ဖတ်နေသည်..."} caption={en ? "Syncing task activity" : "Task လုပ်ဆောင်မှုများကို စစ်ဆေးနေပါသည်"} />
            : tasks.length === 0 ? <p className="rounded-lg bg-background/40 p-4 text-xs leading-6 text-muted-foreground">{en ? "No GitHub Agent tasks submitted from this account yet." : "ဒီအကောင့်မှ GitHub Agent Team ဆီ ပို့ထားသော Task မရှိသေးပါ။"}</p>
            : <div className="space-y-2">{tasks.map((task) => (
              <article key={task.number} className="rounded-xl border border-border bg-background/35 p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h4 className="min-w-0 flex-1 text-sm font-bold text-foreground">{task.title}</h4>
                  <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary">{task.status}</span>
                </div>
                <p className="mt-2 text-xs leading-6 text-muted-foreground">{task.detail}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[10px] text-muted-foreground">
                  <span>Issue #{task.number}</span>
                  <span>Task ID: {task.taskId}</span>
                  {task.runId && <span>Run ID: {task.runId}</span>}
                  <span>{en ? "Attempt" : "ကြိုးစားမှု"}: {task.attemptCount}</span>
                  <span>{en ? "Updated" : "နောက်ဆုံးပြင်ဆင်ချိန်"}: {new Date(task.updatedAt).toLocaleString(en ? "en-US" : "my-MM", { dateStyle: "medium", timeStyle: "short" })}</span>
                  <a href={task.issueUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">{en ? "Task details" : "အသေးစိတ်ဖတ်ရန်"}</a>
                  {task.pullRequestUrl && <a href={task.pullRequestUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">{en ? "Review result" : "ပြင်ဆင်ချက်ကြည့်ရန်"}</a>}
                </div>
              </article>
            ))}</div>}
        </div>
      )}

      {queue && (
        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-foreground">{en ? "Release Readiness & Goal Gate" : "Release နှင့် Goal ပြီးမြောက်မှု စစ်ဆေးချက်"}</h3>
            <span className="text-[10px] text-muted-foreground">
              {queue.currentStage ? (en ? `Stage ${queue.currentStage} · ` : `အဆင့် ${queue.currentStage} · `) : ""}
              {queue.completedTasks}/{queue.totalTasks} {en ? "completed" : "ပြီးစီး"}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {readinessChecks.map((check) => (
              <div key={check.id} className="rounded-lg border border-border/70 bg-background/40 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-foreground">{en ? check.labelEn : check.labelMy}</span>
                  <span className={"rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase " + (check.status === "ready" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : check.status === "protected" ? "border-cyan-400/30 bg-cyan-400/10 text-cyan-300" : "border-amber-400/30 bg-amber-400/10 text-amber-200")}>
                    {check.status}
                  </span>
                </div>
                <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{en ? check.detailEn : check.detailMy}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <h3 className="text-sm font-extrabold text-foreground">{en ? "Repository Agent Queue" : "Agent Team Roadmap Queue"}</h3>
            <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label={en ? "Filter queue tasks" : "Queue task စစ်ထုတ်ရန်"}>
              {(
                [
                  { id: "all", label: en ? `All (${queue.totalTasks})` : `အားလုံး (${queue.totalTasks})` },
                  { id: "queued", label: en ? `Queued (${queue.queuedTasks})` : `စောင့်ဆိုင်း (${queue.queuedTasks})` },
                  { id: "completed", label: en ? `Completed (${queue.completedTasks})` : `ပြီးစီး (${queue.completedTasks})` },
                  { id: "blocked", label: en ? `Blocked (${queue.blockedTasks})` : `ရပ်ထား (${queue.blockedTasks})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={queueFilter === tab.id}
                  onClick={() => setQueueFilter(tab.id)}
                  className={"rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors " + (queueFilter === tab.id ? "border-primary/40 bg-primary/15 text-primary" : "border-border bg-background/40 text-muted-foreground hover:text-foreground")}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          {queue.lastCheckpointSummary && (
            <p className="rounded-lg border border-border/70 bg-background/40 p-3 text-[11px] leading-5 text-muted-foreground">
              {queue.lastCheckpointSummary}
            </p>
          )}
          {filteredQueueTasks.length === 0 ? (
            <p className="rounded-lg border border-border/60 bg-background/30 p-3 text-xs text-muted-foreground">
              {en ? "No queue tasks match this filter." : "ဒီ filter နှင့် ကိုက်ညီသော queue task မရှိပါ။"}
            </p>
          ) : (
            <div className="grid max-h-[420px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredQueueTasks.map((item) => (
                <div key={item.id} className="rounded-lg border border-border/70 bg-background/35 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-foreground">{item.title}</p>
                    <span className={"shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold " + (item.status === "completed" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : item.status === "in_progress" ? "border-cyan-400/30 bg-cyan-400/10 text-cyan-300" : item.status === "blocked" ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : "border-primary/20 bg-primary/10 text-primary")}>
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-muted-foreground">{item.checkpoint}</p>
                  {item.dependencies.length > 0 && (
                    <p className="mt-1.5 font-mono text-[10px] text-muted-foreground/80">
                      {en ? "deps:" : "မှီခို:"} {item.dependencies.join(", ")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Home() {
  const en = useUiLanguage() === "en";
  const [spotlightItems, setSpotlightItems] = useState<HomeGameSpotlightItem[]>([]);
  const [spotlightShown, setSpotlightShown] = useState<HomeGameSpotlightItem[]>([]);
  const [spotlightLoading, setSpotlightLoading] = useState(true);
  const [spotlightFallback, setSpotlightFallback] = useState(false);
  const [failedSpotlightImages, setFailedSpotlightImages] = useState<Set<string>>(() => new Set());
  const [routeUsage, setRouteUsage] = useState<Record<string, number>>({});

  const pickSpotlight = (items: HomeGameSpotlightItem[]) => {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setSpotlightShown(shuffled.slice(0, 4));
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const items = await getHomeGameSpotlight(en ? "en" : "my");
        if (!active) return;
        setSpotlightItems(items);
        pickSpotlight(items);
      } catch {
        if (!active) return;
        setSpotlightItems([]);
        setSpotlightShown([]);
        setSpotlightFallback(true);
      } finally {
        if (active) setSpotlightLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [en]);

  useEffect(() => {
    if (spotlightLoading || spotlightItems.length < 2) return;
    const rotate = window.setInterval(() => {
      if (document.visibilityState === "visible") pickSpotlight(spotlightItems);
    }, 15000);
    return () => window.clearInterval(rotate);
  }, [spotlightLoading, spotlightItems]);

  useEffect(() => {
    const loadUsage = () => {
      try {
        const stored = JSON.parse(localStorage.getItem("bgc:route-usage:v1") ?? "{}") as Record<string, number>;
        setRouteUsage(stored);
      } catch {
        setRouteUsage({});
      }
    };
    loadUsage();
    window.addEventListener("bgc:route-usage-updated", loadUsage);
    window.addEventListener("storage", loadUsage);
    return () => {
      window.removeEventListener("bgc:route-usage-updated", loadUsage);
      window.removeEventListener("storage", loadUsage);
    };
  }, []);

  const quickAccessItems = useMemo(() => nav
    .filter((item) => item.to !== "/" && item.to !== "/about")
    .map((item) => ({ ...item, visits: Math.max(0, Number(routeUsage[item.to]) || 0) }))
    .filter((item) => item.visits > 0)
    .sort((a, b) => b.visits - a.visits || nav.findIndex((n) => n.to === a.to) - nav.findIndex((n) => n.to === b.to))
    .slice(0, 4), [routeUsage]);

  return (
    <div className="home-dashboard space-y-5 pb-6 sm:space-y-6">
      <section className="esports-hero home-hero relative isolate min-h-[330px] overflow-hidden rounded-3xl border border-white/10 p-5 shadow-2xl shadow-black/20 sm:min-h-[360px] sm:p-7 lg:p-8">
        <CrossfadeHeroArtwork />
        <div className="relative z-10 flex min-h-[290px] flex-col justify-between sm:min-h-[310px]">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[10px] font-bold tracking-[.2em] text-primary backdrop-blur">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              MY GAMING AI AGENT <span className="text-white/40">/</span> CREATOR COMMAND CENTER
            </div>
            <h1 className="max-w-2xl font-display text-[2.15rem] font-black leading-[.98] tracking-[-.045em] text-white sm:text-5xl lg:text-6xl">
              PLAY WITH<br /><span className="text-primary [text-shadow:0_0_34px_rgba(163,230,53,.2)]">PURPOSE.</span><br />CREATE WITH AI.
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-7 text-slate-200/85 sm:text-base">
              {en ? "Your all-in-one gaming creator workspace. Plan smarter, create faster, and turn gameplay into content worth sharing." : "Gaming Creator တစ်ယောက်အတွက် လိုအပ်တဲ့ AI Tools တွေကို တစ်နေရာတည်းမှာ အသုံးပြုပါ။ Idea ရှာဖွေခြင်းကနေ Content ဖန်တီးခြင်း၊ တိုးတက်မှုစီမံခြင်းအထိ ပိုမိုစနစ်ကျစွာ လုပ်ဆောင်လိုက်ပါ။"}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link to="/ideas" search={{ game: "" }} className="esports-action group inline-flex items-center gap-2 px-5 py-3.5 text-sm font-extrabold shadow-lg shadow-primary/15">
                <Sparkles className="h-4 w-4" /> {en ? "Create with AI" : "AI နဲ့ စတင်ဖန်တီးမယ်"} <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
          <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-white/15 pt-5 text-[10px] font-bold tracking-[.15em] text-slate-300 sm:mt-5">
            <span className="inline-flex items-center gap-2"><Zap className="h-4 w-4 text-primary" /> IDEAS & SCRIPTS</span>
            <span className="inline-flex items-center gap-2"><Gamepad2 className="h-4 w-4 text-cyan-300" /> HERO KNOWLEDGE</span>
          </div>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute bottom-12 right-7 z-[2] hidden h-28 w-28 items-center justify-center rounded-full border border-white/10 bg-slate-950/25 shadow-[0_0_70px_rgba(163,230,53,.1)] backdrop-blur-sm xl:flex">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-primary/25 bg-primary/10"><Gamepad2 className="h-9 w-9 text-primary" /></div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Lightbulb className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Create" : "ဖန်တီးပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Ideas, scripts & captions" : "Idea၊ Script၊ Caption"}</p></div>
        </div>
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Target className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Improve" : "တိုးတက်အောင်လုပ်ပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Editing & creator strategy" : "Editing နဲ့ Creator Strategy"}</p></div>
        </div>
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300"><ShieldCheck className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Organize" : "စနစ်တကျစီမံပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Plan, save & review" : "Plan၊ Save၊ Review"}</p></div>
        </div>
      </section>

      <section aria-labelledby="agent-team-heading" className="relative overflow-hidden rounded-2xl border border-primary/25 bg-[linear-gradient(120deg,rgba(132,204,22,.11),rgba(15,23,42,.92)_45%,rgba(30,41,59,.8))] p-5 shadow-lg shadow-black/10 sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/10 text-primary"><Bot className="h-6 w-6" /></div>
            <div className="min-w-0">
              <div className="esports-kicker">AUTONOMOUS WORKSPACE</div>
              <h2 id="agent-team-heading" className="mt-1 text-lg font-extrabold text-foreground sm:text-xl">{en ? "AI Agent Team" : "AI Agent Team စီမံခန့်ခွဲမှု"}</h2>
              <p className="mt-1 max-w-2xl text-xs leading-6 text-muted-foreground">{en ? "Open the agent workflow, launch a task, and review the project queue and checkpoints from one place." : "Agent တွေကို Run လုပ်ရန်၊ Task အသစ်စတင်ရန်နဲ့ လုပ်ဆောင်မှုအခြေအနေ၊ Queue၊ Checkpoint များကို တစ်နေရာတည်းက ဝင်ကြည့်ပါ။"}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-primary"><Workflow className="h-3 w-3" /> {en ? "Every 6h & on-demand" : "၆ နာရီတစ်ကြိမ်နှင့် လိုအပ်သလို Run နိုင်သည်"}</span>
                <span className="rounded-full border border-border bg-background/40 px-2.5 py-1">{en ? "Local Plan + Auto-Merge Pipeline" : "Local Plan နှင့် Auto-Merge Pipeline"}</span>
              </div>
            </div>
          </div>
          <div className="relative grid shrink-0 gap-2 sm:min-w-[210px]">
            <a href="https://github.com/yupn427-hash/burma-gameplay-creator/actions/workflows/ai-agent-team.yml" target="_blank" rel="noopener noreferrer" className="esports-action inline-flex min-h-11 items-center justify-center gap-2 px-4 py-3 text-xs font-extrabold shadow-lg shadow-primary/10">
              <Bot className="h-4 w-4" /> {en ? "Open Agent Team" : "Agent Team ဖွင့်ရန်"} <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <div className="grid grid-cols-2 gap-2">
              <a href="https://github.com/yupn427-hash/burma-gameplay-creator/blob/main/.github/agents/tasks.json" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex min-h-10 items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-bold text-foreground"><Workflow className="h-3.5 w-3.5 text-primary" /> {en ? "Queue" : "Task Queue"} <ExternalLink className="h-3 w-3" /></a>
              <a href="https://github.com/yupn427-hash/burma-gameplay-creator/issues/78" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex min-h-10 items-center justify-center gap-1.5 px-2 py-2 text-[11px] font-bold text-foreground"><ClipboardList className="h-3.5 w-3.5 text-primary" /> {en ? "Roadmap" : "Roadmap"} <ExternalLink className="h-3 w-3" /></a>
            </div>
          </div>
        </div>
      </section>

      <details open className="home-expandable esports-panel overflow-hidden"><summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-foreground">{en ? "AI Agent Team · tasks and reports" : "AI Agent Team · Task နှင့် Report များ"}</summary><div className="border-t border-border/70 p-3 sm:p-4"><AgentTaskCenter /></div></details>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="esports-kicker">YOUR CREATOR TOOLKIT</div>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">{en ? "Everything you need to level up" : "Creator တစ်ယောက်အတွက် လိုအပ်တဲ့ Tools များ"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{en ? "Choose a workspace and keep your creative momentum going." : "လုပ်ဆောင်လိုတဲ့အပိုင်းကို ရွေးပြီး ဆက်လက်ဖန်တီးလိုက်ပါ။"}</p>
          </div>
          <span className="rounded-full border border-border bg-secondary/60 px-3 py-1.5 text-[10px] font-bold tracking-wider text-muted-foreground">5 WORKSPACES</span>
        </div>
        <div className="home-tool-grid grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-5">
          {TOOL_CARDS.map((tool) => (
            <Link key={tool.to} to={tool.to} {...(tool.to === "/ideas" ? { search: { game: "" } } : tool.to === "/encyclopedia" ? { search: { game: "", hero: "" } } : {})} className="home-tool-card group flex min-h-[112px] flex-col items-center justify-center rounded-2xl border border-border/80 bg-card/70 px-2 py-3 text-center transition duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[126px] sm:py-4">
              <span className={"grid h-12 w-12 place-items-center transition duration-200 group-hover:scale-110 sm:h-14 sm:w-14 " + tool.iconTone}>
                <tool.icon className="h-8 w-8 sm:h-9 sm:w-9" strokeWidth={1.8} />
              </span>
              <h3 className="mt-3 max-w-full text-xs font-bold leading-5 text-foreground sm:mt-4 sm:text-sm">{en ? tool.titleEn : tool.titleMy}</h3>
            </Link>
          ))}
        </div>
      </section>

      <details className="home-expandable esports-panel overflow-hidden"><summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-foreground">{en ? "AI Game Spotlight · explore heroes" : "AI Game Spotlight · Hero များကို လေ့လာရန်"}</summary><div className="space-y-4 border-t border-border/70 p-3 sm:p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="esports-kicker">AI GAME SPOTLIGHT</div>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">{en ? "Games & heroes to explore" : "စူးစမ်းလေ့လာရန် Game နှင့် Hero များ"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{en ? "A rotating selection from heroes discovered and saved in your app." : "App ထဲမှာ ရှာဖွေတွေ့ရှိပြီး သိမ်းဆည်းထားတဲ့ Hero များကို အလှည့်ကျ ပြသပေးပါတယ်။"}</p>
          </div>
          <button type="button" onClick={() => pickSpotlight(spotlightItems)} disabled={spotlightLoading || spotlightItems.length < 2} aria-label={en ? "Show another hero selection" : "Hero အတွဲအသစ် ပြရန်"} className="esports-outline inline-flex min-h-10 items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:text-primary disabled:opacity-50">
            <RefreshCw className="h-3.5 w-3.5 text-primary" /> {en ? "Refresh selection" : "အတွဲအသစ်ကြည့်မယ်"}
          </button>
        </div>
        {spotlightLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={en ? "Loading heroes" : "Hero များ ဖတ်နေသည်"}>{[0, 1, 2, 3].map((item) => <div key={item} className="esports-panel overflow-hidden p-0"><div className="h-40 animate-pulse bg-white/[.06]" /><div className="space-y-3 p-4"><div className="h-3 w-1/3 animate-pulse rounded bg-white/[.08]" /><div className="h-5 w-2/3 animate-pulse rounded bg-white/[.08]" /><div className="h-12 animate-pulse rounded-lg bg-white/[.05]" /></div></div>)}</div>
        ) : spotlightShown.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {spotlightShown.map((item) => {
              const imageKey = item.game + "::" + item.hero;
              return (
                <article key={item.game + item.hero} className="esports-panel group flex min-h-[205px] flex-col overflow-hidden p-0 transition hover:border-primary/30">
                  <div className="relative h-44 overflow-hidden bg-gradient-to-br from-slate-800 via-slate-900 to-emerald-950">
                    {item.imageUrl && !failedSpotlightImages.has(imageKey) ? (
                      <img src={item.imageUrl} alt={item.hero + " from " + item.game} loading="lazy" className="h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-105" onError={() => setFailedSpotlightImages((current) => new Set(current).add(imageKey))} />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_35%,rgba(74,222,128,.2),transparent_65%)]"><span className="font-display text-5xl font-black tracking-widest text-white/15">{item.hero.slice(0, 1).toUpperCase()}</span></div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/15 to-transparent" />
                    <span className="absolute bottom-3 left-3 rounded-md border border-white/20 bg-slate-950/70 px-2 py-1 text-[10px] font-bold tracking-wide text-white backdrop-blur">{item.genre}</span>
                    <span className="absolute right-3 top-3 rounded-md border border-white/15 bg-slate-950/60 px-2 py-1 text-[10px] font-semibold text-white/90">{item.game}</span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{en ? "FEATURED HERO" : "ဖော်ပြထားသော HERO"}</p>
                    <h3 className="mt-1 font-display text-base font-bold text-primary">{item.hero}</h3>
                    <p className="mt-2 flex-1 text-xs leading-6 text-muted-foreground">{item.description}</p>
                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
                      <Link to="/encyclopedia" search={{ game: item.game, hero: item.hero }} className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">{en ? "Hero details" : "Hero အသေးစိတ်"} <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                      <Link to="/ideas" search={{ game: item.game }} className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">{en ? "Create content" : "Content ဖန်တီးရန်"} <Zap className="h-3.5 w-3.5 text-primary" /></Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="esports-panel p-6 text-center text-sm text-muted-foreground">
            {en ? "No discovered heroes yet. Search for a hero in Hero Encyclopedia to add it here." : "Hero များ မတွေ့ရှိရသေးပါ။ Hero Encyclopedia မှာ Hero တစ်ခုကို ရှာဖွေပြီး ဒီနေရာမှာ ထည့်သွင်းနိုင်ပါတယ်။"}
            <div className="mt-3"><Link to="/encyclopedia" search={{ game: "", hero: "" }} className="inline-flex items-center gap-2 text-xs font-bold text-primary">{en ? "Discover a hero" : "Hero ရှာဖွေရန်"} <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
          </div>
        )}
        
      </div></details>
      <details className="home-expandable esports-panel overflow-hidden"><summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-foreground">{en ? "Creator playbook & quick access" : "Creator လုပ်ငန်းစဉ်နှင့် Quick Access"}</summary><div className="border-t border-border/70 p-3 sm:p-4"><section className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <div className="esports-panel p-5 sm:p-6">
          <div className="esports-kicker">CREATOR PLAYBOOK</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "A simple workflow. Better content." : "အဆင့်လိုက်လုပ်ဆောင်ပြီး Content ပိုကောင်းအောင် ဖန်တီးပါ"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Move from an idea to a publish-ready plan." : "Idea တစ်ခုကနေ ထုတ်ဝေရန်အသင့် Content အထိ စနစ်တကျ လုပ်ဆောင်ပါ။"}</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">STEP 01</span><Target className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Pick your angle" : "အကြောင်းအရာရွေးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Choose a game, hero, and audience." : "Game၊ Hero နဲ့ ပရိသတ်ကို သတ်မှတ်ပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">STEP 02</span><Sparkles className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Build with AI" : "AI နဲ့ဖန်တီးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Generate a hook, script, and caption." : "Hook၊ Script နဲ့ Caption ဖန်တီးပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">STEP 03</span><CheckCircle2 className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Review & publish" : "စစ်ဆေးပြီး တင်ဆက်ပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Polish your edit and plan the post." : "ပြန်လည်စစ်ဆေးပြီး တင်မည့်အချိန် စီစဉ်ပါ။"}</p></li>
          </ol>
        </div>
        <div className="esports-panel flex flex-col p-5 sm:p-6">
          <div className="esports-kicker">QUICK ACCESS</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "Recently used workspaces" : "မကြာခဏ အသုံးပြုသောနေရာများ"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Your top tools on this browser." : "ဒီ Browser မှာ အသုံးများတဲ့ Tools များ။"}</p>
          <div className="mt-5 grid flex-1 grid-cols-2 gap-2">
            {quickAccessItems.length > 0 ? quickAccessItems.map((item) => (
              <Link key={item.to} to={item.to} className="esports-outline flex min-w-0 items-center gap-2 p-3 text-xs font-semibold text-foreground">
                <item.icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{en ? ({
                  "/ideas": "Creator Studio", "/encyclopedia": "Hero Encyclopedia", "/editing": "Editing Assistant",
                  "/saved": "Saved Results", "/settings": "Settings",
                } as Record<string, string>)[item.to] ?? item.label : item.label}</span>
                <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary">{item.visits}</span>
              </Link>
            )) : (
              <p className="col-span-2 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">{en ? "Your frequently used tools will appear here after you visit them." : "Tool တွေကို ဝင်ရောက်အသုံးပြုပြီးနောက် ဒီနေရာမှာ အလိုအလျောက် ပေါ်လာပါမယ်။"}</p>
            )}
          </div>
          <p className="mt-3 text-[10px] text-muted-foreground">{en ? "Based on visits saved in this browser." : "ဒီ Browser ထဲမှာ သိမ်းထားတဲ့ အသုံးပြုမှုအကြိမ်ရေအပေါ် အခြေခံထားသည်။"}</p>
        </div>
      </section></div></details>
      <details className="home-expandable esports-panel overflow-hidden"><summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-foreground">{en ? "Community & updates" : "Community နှင့် Update များ"}</summary><div className="border-t border-border/70 p-3 sm:p-4"><section className="esports-panel flex flex-col gap-4 overflow-hidden p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Gamepad2 className="h-5 w-5" /></div>
          <div><div className="esports-kicker">STAY CONNECTED</div><h2 className="mt-1 font-bold">{en ? "Keep building with the community" : "Creator Community နဲ့ ဆက်သွယ်ထားပါ"}</h2><p className="mt-1 text-xs text-muted-foreground">{en ? "Share feedback and follow creator updates." : "အကြံပြုချက်ပေးပို့ခြင်းနဲ့ Creator update များကို လိုက်လံကြည့်ရှုနိုင်ပါတယ်။"}</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><Facebook className="h-4 w-4 text-primary" />Facebook</a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><span className="font-bold">♪</span>TikTok</a>
        </div>
      </section></div></details>
    </div>
  );
}
