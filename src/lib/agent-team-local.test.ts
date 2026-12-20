import { beforeEach, describe, expect, it } from "vitest";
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
} from "./agent-team-local";

describe("agent-team-local", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("matches relevant app workspaces and classifies low-risk tasks", () => {
    const plan = buildLocalAgentPlan("Improve Voice-over Studio WAV audio export and rehearsal controls", "en");
    expect(plan.risk).toBe("low");
    expect(plan.status).toBe("ready");
    expect(plan.readOnlyProtected).toBe(false);
    expect(plan.targetFiles).toContain("src/routes/voiceover.tsx");
    expect(plan.targetFiles).toContain("src/lib/voiceover-local-audio.ts");
    expect(plan.securityGate).toContain("PASS");
    expect(plan.acceptanceCriteria.length).toBeGreaterThanOrEqual(3);
  });

  it("marks Subtitle Studio plans as read-only protected requiring owner approval", () => {
    const plan = buildLocalAgentPlan("Fix mobile layout on Subtitle Studio captions", "en");
    expect(plan.readOnlyProtected).toBe(true);
    expect(plan.risk).toBe("high");
    expect(plan.status).toBe("owner_review");
    expect(plan.securityGate).toContain("READ-ONLY PROTECTED");
  });

  it("flags protected domain keywords as high-risk requiring owner review", () => {
    const plan = buildLocalAgentPlan("Update Supabase auth secrets and Cloudflare deploy keys", "en");
    expect(plan.risk).toBe("high");
    expect(plan.status).toBe("owner_review");
    expect(plan.securityGate).toContain("Owner review required");
  });

  it("rejects empty or overly short task inputs", () => {
    expect(() => buildLocalAgentPlan("hi", "en")).toThrow(/at least 5 characters/i);
  });

  it("builds a valid AGENT_TASK_CONTRACT markdown payload", () => {
    const plan = buildLocalAgentPlan("Improve Voice-over Studio accessibility labels", "en");
    const markdown = buildAgentTaskContractMarkdown(plan, 42);
    expect(markdown).toContain("<!-- ai-agent-task -->");
    const match = markdown.match(/<!-- AGENT_TASK_CONTRACT\n([\s\S]*?)\n-->/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]);
    expect(parsed.schema_version).toBe(1);
    expect(parsed.issue_number).toBe(42);
    expect(parsed.issue_title).toMatch(/^\[App Task\] /);
    expect(parsed.files_to_change).toEqual(parsed.review_files);
    expect(parsed.risk).toBe("low");
  });

  it("evaluates Agent readiness checks accurately without fabricating live proof", () => {
    const checks = evaluateAgentReadiness({
      totalTasks: 21,
      completedTasks: 19,
      queuedTasks: 2,
      inProgressTasks: 0,
      blockedTasks: 0,
      currentStage: 3,
      activeTask: null,
      lastCheckpointAt: null,
      lastCheckpointSummary: null,
      tasks: [],
    });
    expect(checks.find((item) => item.id === "queue-progress")?.status).toBe("pending");
    expect(checks.find((item) => item.id === "live-proof")?.status).toBe("pending");
    expect(checks.find((item) => item.id === "subtitle-safeguard")?.status).toBe("protected");
  });

  it("persists, toggles completion, and deletes local plans in localStorage", () => {
    const plan = buildLocalAgentPlan("Improve Hero Encyclopedia mobile card spacing", "en");
    saveLocalAgentTask(plan);
    expect(loadLocalAgentTasks()).toHaveLength(1);

    const toggled = toggleLocalAgentTaskCompleted(plan.id);
    expect(toggled[0]?.status).toBe("completed");

    const reopened = toggleLocalAgentTaskCompleted(plan.id);
    expect(reopened[0]?.status).toBe("ready");

    const afterDelete = deleteLocalAgentTask(plan.id);
    expect(afterDelete).toHaveLength(0);
  });

  it("generates autonomous 5-stage execution blueprints and safe CLI commands", () => {
    const routine = buildLocalAgentPlan("Improve Voice-over Studio export speed", "en");
    const stages = buildAutonomousGoalStages(routine, "en");
    expect(stages).toHaveLength(5);
    expect(stages[0]?.status).toBe("ready");
    expect(stages[4]?.status).toBe("pending");
    expect(stages[4]?.label).toMatch(/Auto-Merge & Deploy/i);

    const protectedPlan = buildLocalAgentPlan("Update Subtitle Studio layout", "en");
    const gatedStages = buildAutonomousGoalStages(protectedPlan, "en");
    expect(gatedStages[1]?.status).toBe("gated");
    expect(gatedStages[2]?.status).toBe("gated");
    expect(gatedStages[4]?.status).toBe("gated");
    expect(gatedStages[4]?.label).toMatch(/Owner Review/i);

    const cmd = buildAutonomousCliCommand("Fix Bob's voiceover export");
    expect(cmd).toContain("node .github/agents/autonomous-agent-loop.mjs --mode plan --goal ");
    expect(cmd).toContain("'\\''");

    const url = buildGitHubNewIssueUrl(routine);
    expect(url).toContain("https://github.com/yupn427-hash/burma-gameplay-creator/issues/new?");
    expect(url).toContain("App+Task");
    expect(url).toContain("Acceptance+Criteria");
    expect(QUICK_AGENT_TASK_PRESETS.length).toBeGreaterThanOrEqual(3);
  });

  it("routes pure Burmese prompts to matching studio files and enforces Subtitle Studio guard", () => {
    const voiceoverPlan = buildLocalAgentPlan("အသံသွင်းတဲ့နေရာမှာ ဖုန်းနဲ့ အသုံးပြုရတာ ပိုမြန်အောင် ပြင်ပေးပါ", "my");
    expect(voiceoverPlan.risk).toBe("low");
    expect(voiceoverPlan.targetFiles).toContain("src/routes/voiceover.tsx");
    expect(voiceoverPlan.readOnlyProtected).toBe(false);

    const subtitlePlan = buildLocalAgentPlan("ဗီဒီယို စာတန်းထိုး စာမျက်နှာကို ပြင်ပေးပါ", "my");
    expect(subtitlePlan.readOnlyProtected).toBe(true);
    expect(subtitlePlan.risk).toBe("high");
    expect(subtitlePlan.status).toBe("owner_review");
  });
});
