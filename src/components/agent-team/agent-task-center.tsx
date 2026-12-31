import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowUpRight, Bot, Check, CheckCircle2, ClipboardList, Copy, ExternalLink,
  RefreshCw, ShieldCheck, Sparkles, Target, Trash2, Workflow, Zap,
} from "lucide-react";
import { NeonLoading, useUiLanguage } from "@/components/app/ui";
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
        const { data: sessionData } = await supabase.auth.getSession();
        const sessionToken = sessionData.session?.access_token;
        const response = await fetch("/api/agent-tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(sessionToken ? { Authorization: "Bearer " + sessionToken } : {}) },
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
              ? `Local Agent Plan created and scanned ${execution.auditedRoutes} routes (${execution.matchedFiles.length} matching file(s), ${execution.findingsCount} audit note(s)). Tap "Run on GitHub" to open a PR.`
              : `စစ်ဆေးပြီးပါပြီ — Route ${execution.auditedRoutes} ခု စစ်ဆေးပြီး သက်ဆိုင်ရာ ဖိုင် ${execution.matchedFiles.length} ခု တွေ့ရှိပါတယ်။ Code တကယ်ပြင်ရန် "GitHub မှာ Run မည်" ကို နှိပ်ပါ (သို့မဟုတ် ဒီ Chat ထဲမှာ ပြင်ခိုင်းနိုင်ပါတယ်)။`)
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

  const submitTask = async (event: FormEvent<HTMLFormElement>) => {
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
          <p className="mt-1 text-xs leading-6 text-muted-foreground">{en ? "Write the outcome you want. Build an instant local Agent Team plan anytime, or sync directly with GitHub Actions when connected." : "လိုချင်တဲ့ရလဒ်ကို စာနဲ့ရေးပို့ပါ။ GitHub Token မရှိလည်း Local Workspace Mode ဖြင့် PM/Architect/QA/Security Plan ကို ချက်ချင်းထုတ်နိုင်ပါတယ်။"}</p>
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

