import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const supabaseMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: supabaseMocks.getSession,
    },
  },
}));

vi.mock("@/components/app/ui", () => ({
  seo: () => ({}),
  useUiLanguage: () => "en",
  NeonLoading: ({ label }: { label?: string }) => <div>{label || "Loading..."}</div>,
}));

import { extractIssueRunMetadata, readRepoQueueOverview, summarizeIssueTaskStatus } from "./api.agent-tasks";
import { AgentTaskCenter } from "@/components/agent-team/agent-task-center";

describe("api.agent-tasks helpers", () => {
  it("reads the repository Agent Team queue and state overview", async () => {
    const overview = await readRepoQueueOverview();
    expect(overview).not.toBeNull();
    expect(overview!.totalTasks).toBeGreaterThan(0);
    expect(overview!.completedTasks).toBeGreaterThan(0);
    expect(overview!.tasks.some((item) => item.id === "add-autonomous-qa-and-release")).toBe(true);
  });

  it("extracts runId, taskId, attemptCount, and earlier PR URLs from issue comments", () => {
    const meta = extractIssueRunMetadata(
      {
        number: 512,
        title: "[App Task] Fix voiceover export",
        body: "<!-- ai-agent-task -->\nFix export",
        state: "open",
        created_at: "2026-12-10T00:00:00Z",
        updated_at: "2026-12-10T01:00:00Z",
        html_url: "https://github.com/yupn427-hash/burma-gameplay-creator/issues/512",
        comments_url: "",
      },
      [
        {
          created_at: "2026-12-10T00:10:00Z",
          body: "<!-- queue-attempt-task:app-issue-512;attempt:2;run_id:987654321 -->\nAgent Team attempt 2 started in workflow run 987654321.",
        },
        {
          created_at: "2026-12-10T00:20:00Z",
          body: "Agent Team completed its run.\n\nPR: https://github.com/yupn427-hash/burma-gameplay-creator/pull/599",
        },
        {
          created_at: "2026-12-10T00:30:00Z",
          body: "Human review checkpoint reminder.",
        },
      ],
    );
    expect(meta.runId).toBe("987654321");
    expect(meta.taskId).toBe("app-issue-512");
    expect(meta.attemptCount).toBe(2);
    expect(meta.prUrl).toBe("https://github.com/yupn427-hash/burma-gameplay-creator/pull/599");
  });

  it("summarizes guarded auto-merge and Cloudflare deploy states from PR and issue comments", () => {
    const deployedSummary = summarizeIssueTaskStatus(
      { state: "closed" },
      [
        {
          created_at: "2026-12-10T00:25:00Z",
          body: "Auto-merged PR #599 (https://github.com/yupn427-hash/burma-gameplay-creator/pull/599) into main and triggered Build and deploy to Cloudflare Workers.",
        },
      ],
      { merged: true, state: "closed" },
      "https://github.com/yupn427-hash/burma-gameplay-creator/pull/599",
    );
    expect(deployedSummary.status).toContain("Auto-Merge ပြီး Cloudflare Deploy");

    const pausedSummary = summarizeIssueTaskStatus(
      { state: "open" },
      [
        {
          created_at: "2026-12-10T00:25:00Z",
          body: "Guarded auto-merge paused because one or more PR status checks failed. PR: https://github.com/yupn427-hash/burma-gameplay-creator/pull/600",
        },
      ],
      { merged: false, state: "open" },
      "https://github.com/yupn427-hash/burma-gameplay-creator/pull/600",
    );
    expect(pausedSummary.status).toContain("Auto-Merge ရပ်ထား");
  });
});

describe("AgentTaskCenter", () => {
  beforeEach(() => {
    window.localStorage.clear();
    supabaseMocks.getSession.mockResolvedValue({ data: { session: null } });
  });

  it("works in Local Workspace Mode without GitHub tokens or sign-in and shows repository queue", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            execution: {
              ranOnServer: true,
              auditedRoutes: 27,
              matchedFiles: ["src/routes/voiceover.tsx", "src/lib/voiceover-local-audio.ts"],
              matchedTests: ["src/routes/voiceover.test.tsx"],
              findingsCount: 6,
              topFindings: [{ severity: "medium", file: "src/routes/ai-learning-memory.tsx", summary: "Uses blocking native browser dialog" }],
              plannedTaskCount: 2,
              nextActionLabel: "Ready (2 file(s), 1 test(s) matched)",
              ranAt: "2026-12-20T00:00:00.000Z",
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          tasks: [],
          githubConfigured: false,
          signedIn: false,
          queue: {
            totalTasks: 21,
            completedTasks: 19,
            queuedTasks: 2,
            inProgressTasks: 0,
            blockedTasks: 0,
            currentStage: 3,
            activeTask: null,
            lastCheckpointAt: "2026-12-02T10:22:00.000Z",
            lastCheckpointSummary: "Stage 3 operational.",
            tasks: [
              {
                id: "add-autonomous-qa-and-release",
                title: "Expand autonomous QA, release verification and maintenance",
                status: "queued",
                priority: 60,
                dependencies: [],
                checkpoint: "Not started.",
                updatedAt: null,
              },
            ],
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<AgentTaskCenter />);

    await waitFor(() => {
      expect(screen.getByText(/Local Workspace Mode \(No Token Needed\)/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Queue: 19\/21 done · 2 queued/i)).toBeInTheDocument();
    expect(screen.getByText(/Release Readiness & Goal Gate/i)).toBeInTheDocument();
    expect(screen.getByText(/Expand autonomous QA, release verification and maintenance/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Completed \(19\)/i }));
    expect(screen.getByText(/No queue tasks match this filter/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Queued \(2\)/i }));
    expect(screen.getByText(/Expand autonomous QA, release verification and maintenance/i)).toBeInTheDocument();

    const textarea = screen.getByLabelText(/What should the Agent Team do\?/i);
    fireEvent.change(textarea, { target: { value: "Improve Voice-over Studio WAV recording controls" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Local Agent Plan/i }));

    await waitFor(() => {
      expect(screen.getByText(/Local Agent Plan created/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Local Agent Team Plans/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Run on GitHub/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://github.com/yupn427-hash/burma-gameplay-creator/issues/new?"),
    );
    expect(screen.getByRole("button", { name: /Copy Contract/i })).toBeInTheDocument();
    expect(screen.getByText(/src\/routes\/voiceover\.tsx/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Polish Mobile Layout/i }));
    expect((textarea as HTMLTextAreaElement).value).toMatch(/mobile spacing/i);

    vi.unstubAllGlobals();
  });
});
