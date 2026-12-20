export type QueueTaskSummary = {
  id: string;
  title: string;
  status: string;
  priority: number;
  dependencies: string[];
  checkpoint: string;
  updatedAt: string | null;
};

export type QueueOverview = {
  totalTasks: number;
  completedTasks: number;
  queuedTasks: number;
  inProgressTasks: number;
  blockedTasks: number;
  currentStage: number | null;
  activeTask: string | null;
  lastCheckpointAt: string | null;
  lastCheckpointSummary: string | null;
  tasks: QueueTaskSummary[];
};

export type ServerExecutionReport = {
  ranOnServer: boolean;
  auditedRoutes: number;
  matchedFiles: string[];
  matchedTests: string[];
  findingsCount: number;
  topFindings: Array<{ severity: string; file: string; summary: string }>;
  plannedTaskCount: number;
  nextActionLabel: string;
  ranAt: string;
};

export type LocalAgentPlanReport = {
  id: string;
  taskId: string;
  title: string;
  taskText: string;
  status: "ready" | "owner_review" | "completed";
  risk: "low" | "medium" | "high";
  readOnlyProtected?: boolean;
  targetFiles: string[];
  targetAreas: string[];
  pmGoal: string;
  architectNotes: string;
  acceptanceCriteria: string[];
  qaChecklist: string[];
  securityGate: string;
  execution?: ServerExecutionReport | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentReadinessCheck = {
  id: string;
  labelEn: string;
  labelMy: string;
  status: "ready" | "pending" | "protected";
  detailEn: string;
  detailMy: string;
};

export type AutonomousGoalStage = {
  step: number;
  id: string;
  label: string;
  status: "ready" | "gated" | "pending";
  detail: string;
};

const LOCAL_STORAGE_KEY = "bgc:local-agent-tasks:v1";

type WorkspaceRule = {
  areaEn: string;
  areaMy: string;
  files: string[];
  keywords: RegExp;
  readOnlyProtected?: boolean;
};

const WORKSPACE_RULES: WorkspaceRule[] = [
  {
    areaEn: "Voice Over Studio",
    areaMy: "Voice-over Studio",
    files: ["src/routes/voiceover.tsx", "src/lib/voiceover-local-audio.ts"],
    keywords: /\b(voice|voiceover|tts|audio|mic|microphone|wav|speech|narrat)|အသံ|ဗွိုက်|မိုက်/i,
  },
  {
    areaEn: "Subtitle Studio (Read-Only Protected)",
    areaMy: "Subtitle Studio (Read-Only ကာကွယ်ထား)",
    files: ["src/routes/subtitle-studio.tsx", "src/lib/subtitle-local.ts"],
    keywords: /\b(subtitle|captions?|srt|vtt|transcript|video|cover|16:9)|စာတန်း|ဗီဒီယို/i,
    readOnlyProtected: true,
  },
  {
    areaEn: "Gaming Creator Studio",
    areaMy: "Creator Studio (Ideas & Scripts)",
    files: ["src/routes/ideas.tsx", "src/lib/services.ts"],
    keywords: /\b(idea|script|hashtag|hook|caption|creator studio|content)|အကြံဉာဏ်|ဇာတ်ညွှန်း/i,
  },
  {
    areaEn: "Hero Encyclopedia",
    areaMy: "Hero Encyclopedia",
    files: ["src/routes/encyclopedia.tsx", "src/routes/api.hero-data.ts"],
    keywords: /\b(hero|heroes|encyclopedia|lore|character|mlbb|dota|lol|aov)|ဟီးရိုး/i,
  },
  {
    areaEn: "AI Learning Memory",
    areaMy: "AI Learning Memory",
    files: ["src/routes/ai-learning-memory.tsx"],
    keywords: /\b(memory|learning|embedding|semantic)|မှတ်ဉာဏ်/i,
  },
  {
    areaEn: "Dashboard & Agent Team",
    areaMy: "Dashboard နှင့် Agent Team",
    files: ["src/routes/index.tsx", "src/routes/api.agent-tasks.ts"],
    keywords: /\b(home|dashboard|agent|queue|task center|workflow|mobile|ui|layout|accessibility)|ပင်မ|စာမျက်နှာ|ဒီဇိုင်း|ဖုန်း|ခလုတ်|အေဂျင့်/i,
  },
];

const HIGH_RISK_PATTERN = /\b(auth|authentication|password|secret|api[ _-]?key|token|supabase|migration|sql|database|cloudflare|wrangler|deploy|billing|payment)\b/i;
const MEDIUM_RISK_PATTERN = /\b(api|server|route|upload|oauth|security|cors|header)\b/i;

export function buildLocalAgentPlan(rawTask: string, lang: "my" | "en" = "my"): LocalAgentPlanReport {
  const cleaned = rawTask.trim().replace(/\r\n/g, "\n");
  if (cleaned.length < 5) {
    throw new Error(
      lang === "en"
        ? "Task description must be at least 5 characters."
        : "Task စာသားကို အနည်းဆုံး ၅ လုံး ရေးပေးပါ။",
    );
  }
  const firstLine = cleaned.split("\n").map((line) => line.trim()).find(Boolean) ?? "Local Agent Task";
  const title = firstLine.slice(0, 90);

  const matchedRules = WORKSPACE_RULES.filter((rule) => rule.keywords.test(cleaned));
  const selectedRules = matchedRules.length > 0
    ? matchedRules.slice(0, 3)
    : [WORKSPACE_RULES[WORKSPACE_RULES.length - 1]];

  const readOnlyProtected = selectedRules.some((rule) => Boolean(rule.readOnlyProtected));
  const targetFiles = [...new Set(selectedRules.flatMap((rule) => rule.files))].slice(0, 5);
  const targetAreas = selectedRules.map((rule) => (lang === "en" ? rule.areaEn : rule.areaMy));

  const risk: "low" | "medium" | "high" = HIGH_RISK_PATTERN.test(cleaned) || readOnlyProtected
    ? "high"
    : MEDIUM_RISK_PATTERN.test(cleaned)
      ? "medium"
      : "low";

  const now = new Date().toISOString();
  const idSuffix = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  const taskId = "local-" + idSuffix;

  const pmGoal = lang === "en"
    ? `Deliver "${title}" within bounded scope across ${targetAreas.join(", ")}.`
    : `"${title}" ကို ${targetAreas.join("၊ ")} အပိုင်းများအတွင်း စနစ်တကျ အကောင်အထည်ဖော်ရန်။`;

  const architectNotes = readOnlyProtected
    ? (lang === "en"
        ? "Subtitle Studio is read-only protected. Only inspect and report findings; Owner approval is mandatory before touching protected files."
        : "Subtitle Studio ကို Read-only ကာကွယ်ထားပါသည်။ စစ်ဆေးမှုသာပြုလုပ်ပြီး Protected ဖိုင်များကို ပြင်ဆင်ရန် Owner အတည်ပြုချက် လိုအပ်ပါသည်။")
    : risk === "high"
      ? (lang === "en"
          ? "Touches protected boundaries (auth, secrets, database, or deployment). Owner review is mandatory before applying changes."
          : "Auth၊ Secret၊ Database သို့မဟုတ် Deployment အပိုင်းများ ပါဝင်နေသဖြင့် ပြင်ဆင်မှုမလုပ်မီ Owner Review မဖြစ်မနေ လိုအပ်ပါသည်။")
      : (lang === "en"
          ? "Scoped strictly to non-protected UI/workspace files. Preserves 16:9 video previews, server-only secrets, and offline compatibility."
          : "Protected file များကို မထိခိုက်ဘဲ UI/Workspace ဖိုင်များအတွင်းသာ ကန့်သတ်ထားပါသည်။ 16:9 Video preview နှင့် Offline အသုံးပြုနိုင်မှုကို ထိန်းသိမ်းပါမည်။");

  const acceptanceCriteria = lang === "en"
    ? [
        `Requested behavior for "${title}" works cleanly on both mobile and desktop.`,
        `Changes remain limited to the ${targetFiles.length} approved workspace file(s).`,
        "No API keys, tokens, or personal data are exposed in client code or logs.",
        "Build, type-check, lint, and Vitest test suite pass without regressions.",
      ]
    : [
        `"${title}" လုပ်ဆောင်ချက်သည် Mobile နှင့် Desktop နှစ်မျိုးလုံးတွင် ချောမွေ့စွာ အလုပ်လုပ်ရမည်။`,
        `ပြင်ဆင်မှုများသည် သတ်မှတ်ထားသော ဖိုင် ${targetFiles.length} ခုအတွင်းသာ ရှိရမည်။`,
        "API key နှင့် ကိုယ်ရေးအချက်အလက်များ Client code ထဲသို့ မပေါက်ကြားစေရ။",
        "Build, Type-check, Lint နှင့် Test များ အားလုံး အောင်မြင်ရမည်။",
      ];

  const qaChecklist = lang === "en"
    ? [
        "npm run build succeeds cleanly",
        "npx tsc --noEmit passes with 0 type errors",
        "npm test passes all Vitest suites",
        "node --test .github/agents/*.test.mjs passes Agent policy checks",
      ]
    : [
        "npm run build အောင်မြင်စွာ ပြီးစီးခြင်း",
        "TypeScript type-check error 0 ဖြစ်ခြင်း",
        "Vitest unit/UI test များ အားလုံးအောင်မြင်ခြင်း",
        "Agent Team policy test များ အောင်မြင်ခြင်း",
      ];

  const securityGate = readOnlyProtected
    ? (lang === "en"
        ? "READ-ONLY PROTECTED — Owner approval required before editing Subtitle Studio."
        : "READ-ONLY ကာကွယ်ထား — Subtitle Studio ကို ပြင်ဆင်ရန် Owner အတည်ပြုချက် လိုအပ်ပါသည်။")
    : risk === "high"
      ? (lang === "en"
          ? "HOLD — Owner review required (protected domain keywords detected)."
          : "OWNER REVIEW လိုအပ် — Protected အပိုင်းများ ပါဝင်နေပါသည်။")
      : (lang === "en"
          ? "PASS — Safe workspace scope, zero secret exposure."
          : "PASS — လုံခြုံသော Workspace scope အတွင်း ရှိပါသည်။");

  return {
    id: taskId,
    taskId,
    title,
    taskText: cleaned,
    status: risk === "high" ? "owner_review" : "ready",
    risk,
    readOnlyProtected,
    targetFiles,
    targetAreas,
    pmGoal,
    architectNotes,
    acceptanceCriteria,
    qaChecklist,
    securityGate,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Generates an owner-explicit AGENT_TASK_CONTRACT block compatible with
 * `.github/agents/agent-task-contract.mjs` so plans can run on GitHub Actions
 * without invoking a planning model provider.
 */
export function buildAgentTaskContractMarkdown(plan: LocalAgentPlanReport, issueNumber = 0): string {
  const issueTitle = `[App Task] ${plan.title}`.slice(0, 120);
  const goal = plan.pmGoal.length >= 10
    ? plan.pmGoal.slice(0, 500)
    : `${plan.title} — ${plan.pmGoal}`.slice(0, 500);
  const rationale = plan.architectNotes.length >= 20
    ? plan.architectNotes.slice(0, 1000)
    : `Bounded workspace change across ${plan.targetFiles.join(", ")}.`;

  const contract = {
    schema_version: 1,
    issue_number: issueNumber,
    issue_title: issueTitle,
    goal,
    files_to_change: plan.targetFiles.slice(0, 5),
    review_files: plan.targetFiles.slice(0, 12),
    acceptance_criteria: plan.acceptanceCriteria.slice(0, 20),
    risk: plan.risk,
    architecture_rationale: rationale,
  };

  return [
    "<!-- ai-agent-task -->",
    `<!-- AGENT_TASK_CONTRACT\n${JSON.stringify(contract, null, 2)}\n-->`,
    "",
    plan.taskText,
  ].join("\n");
}

/**
 * Generates the 5-stage autonomous execution blueprint shown inside each local
 * plan card, honestly reflecting protected-path and live-evidence gates.
 */
export function buildAutonomousGoalStages(
  plan: LocalAgentPlanReport,
  lang: "my" | "en" = "my",
): AutonomousGoalStage[] {
  const gated = Boolean(plan.readOnlyProtected) || plan.risk === "high";
  const canAutoMerge = plan.risk === "low" && !plan.readOnlyProtected;
  const done = plan.status === "completed";

  return [
    {
      step: 1,
      id: "discover",
      label: lang === "en" ? "Discover" : "ရှာဖွေစစ်ဆေး",
      status: "ready",
      detail: lang === "en"
        ? `${plan.targetFiles.length} matched file(s) & tests`
        : `သက်ဆိုင်ရာ ဖိုင် ${plan.targetFiles.length} ခုနှင့် test များ ရှာပြီး`,
    },
    {
      step: 2,
      id: "decompose",
      label: lang === "en" ? "Decompose" : "Task ခွဲဝေ",
      status: gated ? "gated" : "ready",
      detail: gated
        ? (lang === "en" ? "Owner review gate active" : "Owner စစ်ဆေးမှု လိုအပ်")
        : (lang === "en" ? "Bounded <=5 files contract" : "ဖိုင် ၅ ခုအောက် contract အသင့်"),
    },
    {
      step: 3,
      id: "execute",
      label: lang === "en" ? "Build & Repair" : "ပြင်ဆင် & Self-Heal",
      status: done ? "ready" : gated ? "gated" : "pending",
      detail: lang === "en"
        ? "Free-tier fallback & quota-safe retry"
        : "Free-tier fallback နှင့် အလိုအလျောက် ပြန်စမ်း",
    },
    {
      step: 4,
      id: "verify",
      label: lang === "en" ? "QA & Security" : "QA & Security",
      status: done ? "ready" : "pending",
      detail: lang === "en"
        ? "Tests, diff scan & route audit"
        : "Test၊ security diff scan နှင့် audit",
    },
    {
      step: 5,
      id: "release",
      label: canAutoMerge
        ? (lang === "en" ? "Auto-Merge & Deploy" : "Auto-Merge & Deploy")
        : (lang === "en" ? "Owner Review & Deploy" : "Owner Review & Deploy"),
      status: done ? "ready" : gated ? "gated" : "pending",
      detail: canAutoMerge
        ? (lang === "en"
            ? "Auto-merge verified PR + Cloudflare deploy"
            : "QA+Security အောင်လျှင် Auto-Merge & Cloudflare Deploy")
        : (lang === "en"
            ? "Owner approval required before merge + deploy"
            : "Merge & Deploy မတိုင်မီ Owner Review လိုအပ်"),
    },
  ];
}

/**
 * Formats a POSIX-safe command for running the autonomous loop locally.
 */
export function buildAutonomousCliCommand(goal: string): string {
  const cleaned = String(goal || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const escaped = cleaned.replace(/'/g, `'\\''`);
  return `node .github/agents/autonomous-agent-loop.mjs --mode plan --goal '${escaped}'`;
}

export const QUICK_AGENT_TASK_PRESETS = [
  {
    id: "voiceover-polish",
    labelMy: "အသံသွင်း / Voice-over ပိုကောင်းအောင်လုပ်မယ်",
    labelEn: "Improve Voice-over Studio",
    taskMy: "Voice-over Studio မှာ ဖုန်းနဲ့ အသံသွင်းပြီး file ထုတ်တဲ့အပိုင်းကို ပိုမြန်ပြီး သုံးရလွယ်အောင် ပြင်ဆင်ပေးပါ။",
    taskEn: "Improve Voice-over Studio mobile recording and WAV audio export usability.",
  },
  {
    id: "mobile-ui",
    labelMy: "ဖုန်း Screen ဒီဇိုင်း ညှိမယ်",
    labelEn: "Polish Mobile Layout",
    taskMy: "App ထဲက စာမျက်နှာတွေကို ဖုန်း Screen ပေါ်မှာ စာလုံးနဲ့ ခလုတ်တွေ ပိုရှင်းလင်းအောင် ဒီဇိုင်းညှိပေးပါ။",
    taskEn: "Improve mobile spacing, readability, and button tap targets across the dashboard.",
  },
  {
    id: "ideas-studio",
    labelMy: "Gaming Idea & Script ပိုစုံအောင်လုပ်မယ်",
    labelEn: "Upgrade Creator Ideas",
    taskMy: "Creator Studio ထဲက Gaming Idea နဲ့ Script ဖန်တီးမှုတွေ ပိုကောင်းပြီး သုံးရလွယ်အောင် ပြင်ဆင်ပေးပါ။",
    taskEn: "Enhance Creator Studio gaming idea and script generation flow and tests.",
  },
] as const;

const GITHUB_REPO_URL = "https://github.com/yupn427-hash/burma-gameplay-creator";

/**
 * Builds a pre-filled GitHub New Issue link so mobile users can launch an Agent Team
 * task in 1 tap from Chrome without copying JSON or running terminal commands.
 */
export function buildGitHubNewIssueUrl(plan: LocalAgentPlanReport): string {
  const title = `[App Task] ${plan.title}`.slice(0, 120);
  const body = [
    "<!-- ai-agent-task -->",
    "### Goal",
    plan.taskText.slice(0, 900),
    "",
    "### Acceptance Criteria",
    ...plan.acceptanceCriteria.slice(0, 4).map((item) => `- ${item.slice(0, 180)}`),
    "",
    "### Target Files",
    ...plan.targetFiles.slice(0, 5).map((file) => `- ${file}`),
    "",
    `Risk scope: ${plan.risk}${plan.readOnlyProtected ? " (read-only protected)" : ""}`,
  ].join("\n");
  const params = new URLSearchParams({ title, body });
  return `${GITHUB_REPO_URL}/issues/new?${params.toString()}`;
}

export function evaluateAgentReadiness(queue: QueueOverview | null): AgentReadinessCheck[] {
  const total = queue?.totalTasks ?? 0;
  const completed = queue?.completedTasks ?? 0;
  const queued = queue?.queuedTasks ?? 0;
  const blocked = queue?.blockedTasks ?? 0;
  const allDone = total > 0 && completed === total && queued === 0 && blocked === 0;

  return [
    {
      id: "queue-progress",
      labelEn: "Roadmap Queue",
      labelMy: "Roadmap Queue",
      status: allDone ? "ready" : "pending",
      detailEn: total > 0 ? `${completed}/${total} done · ${queued} queued · ${blocked} blocked` : "Queue unavailable",
      detailMy: total > 0 ? `${completed}/${total} ပြီးစီး · ${queued} ခု စောင့်ဆိုင်း · ${blocked} ခု ရပ်ထား` : "Queue ဖတ်မရပါ",
    },
    {
      id: "release-health",
      labelEn: "Auto-Merge & Cloudflare Gate",
      labelMy: "Auto-Merge & Cloudflare စစ်ဆေးမှု",
      status: "ready",
      detailEn: "Low-risk QA+Security PRs auto-merge and dispatch Cloudflare deploy + /health",
      detailMy: "Low-risk QA+Security အောင်ပြီး PR များ Auto-Merge နှင့် Cloudflare Deploy + /health ချိတ်ဆက်ပြီး",
    },
    {
      id: "live-proof",
      labelEn: "Live GitHub/Cloudflare Proof",
      labelMy: "Live Run အထောက်အထား",
      status: "pending",
      detailEn: "Pending next push/dispatch run on GitHub & Cloudflare",
      detailMy: "နောက်တစ်ကြိမ် GitHub/Cloudflare run အောင်မြင်မှု အထောက်အထား စောင့်နေသည်",
    },
    {
      id: "subtitle-safeguard",
      labelEn: "Subtitle Studio Guard",
      labelMy: "Subtitle Studio ကာကွယ်မှု",
      status: "protected",
      detailEn: "Read-only protected during automated audits",
      detailMy: "Audit လုပ်စဉ် Read-only အဖြစ် ကာကွယ်ထားသည်",
    },
  ];
}

export function loadLocalAgentTasks(): LocalAgentPlanReport[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalAgentPlanReport =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as LocalAgentPlanReport).id === "string" &&
        typeof (item as LocalAgentPlanReport).title === "string",
    );
  } catch {
    return [];
  }
}

export function persistLocalAgentTasks(tasks: LocalAgentPlanReport[]): LocalAgentPlanReport[] {
  const bounded = tasks.slice(0, 20);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(bounded));
    } catch {
      // Ignore storage quota errors in restricted browser environments.
    }
  }
  return bounded;
}

export function saveLocalAgentTask(report: LocalAgentPlanReport): LocalAgentPlanReport[] {
  const existing = loadLocalAgentTasks().filter((item) => item.id !== report.id);
  return persistLocalAgentTasks([report, ...existing]);
}

export function toggleLocalAgentTaskCompleted(taskId: string): LocalAgentPlanReport[] {
  const now = new Date().toISOString();
  const updated = loadLocalAgentTasks().map((item) => {
    if (item.id !== taskId) return item;
    const nextStatus: LocalAgentPlanReport["status"] =
      item.status === "completed"
        ? (item.risk === "high" ? "owner_review" : "ready")
        : "completed";
    return { ...item, status: nextStatus, updatedAt: now };
  });
  return persistLocalAgentTasks(updated);
}

export function deleteLocalAgentTask(taskId: string): LocalAgentPlanReport[] {
  return persistLocalAgentTasks(loadLocalAgentTasks().filter((item) => item.id !== taskId));
}
