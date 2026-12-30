import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askJson } from "./ai.server";
import { runCreatorAgentAutomation } from "./creator-agent-runtime";
import type { ContentPackageInput, ContentPackageItem } from "./services";

vi.mock("./ai.server", () => ({ askJson: vi.fn() }));

const input: ContentPackageInput = {
  game: "Honor of Kings Global",
  topic: "Shangguan gameplay",
  audience: "မြန်မာ Gaming ပရိသတ်",
  platform: "both",
  duration: "60",
  tone: "competitive",
  language: "my",
};

function makeItem(index: number): ContentPackageItem {
  return {
    title: `Creator package ${index}`,
    titleOptions: ["A", "B", "C", "D", "E"],
    thumbnailTexts: ["One", "Two", "Three"],
    concept: `Distinct concept ${index}`,
    hook: `Opening hook ${index}`,
    audienceFit: "မြန်မာ Gaming ပရိသတ်အတွက်",
    format: "Gameplay breakdown",
    sequence: ["Record opening", "Show the key moment", "Explain the result"],
    payoff: "A clear practical takeaway",
    editing: "Use concise cuts and readable captions",
    script: `HOOK: ${"မြန်မာစာ".repeat(30)} MAIN CONTENT: ${"ရှင်းပြချက်".repeat(30)} CTA: ${"ကြည့်ရှုပေးပါ".repeat(8)} ${index}`,
    caption: `Caption ${index}`,
    hashtags: Array.from({ length: 8 }, (_, tag) => `#game${index}tag${tag}`),
    cta: "Comment your experience",
    tiktokVersion: "Short vertical edit",
    facebookVersion: "Facebook short video edit",
    accuracyNote: "Verify the exact skill behavior in-game.",
  };
}

function makeGeneration(): { planIdeas: string[]; items: ContentPackageItem[] } {
  return {
    planIdeas: ["Idea one", "Idea two", "Idea three"],
    items: Array.from({ length: 5 }, (_, index) => makeItem(index)),
  };
}

function makeTask() {
  return {
    id: "b1b9c77d-ec4f-4c4c-a6ce-19edc4e5e7a1",
    user_id: "6b82d1bd-2896-4b5f-befe-4e7c5d6f3d1a",
    input,
    attempts: 1,
    max_attempts: 3,
    created_at: "2026-12-30T00:00:00.000Z",
  };
}

let pendingTasks: ReturnType<typeof makeTask>[] = [];
let usageRows: Array<Record<string, unknown>> = [];
let taskUpdates: Array<Record<string, unknown>> = [];
let savedProjects = 0;

function response(value: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  pendingTasks = [makeTask()];
  usageRows = [];
  taskUpdates = [];
  savedProjects = 0;
  vi.stubGlobal("fetch", vi.fn(async (resource: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(resource));
    const method = init?.method ?? "GET";

    if (url.pathname.endsWith("/rpc/schedule_due_creator_agent_tasks")) return response(0);
    if (url.pathname.endsWith("/rpc/claim_creator_agent_task")) {
      const nextTask = pendingTasks.shift();
      return response(nextTask ? [nextTask] : []);
    }
    if (url.pathname.endsWith("/ai_usage_events")) return response([]);
    if (url.pathname.endsWith("/creator_agent_task_usage") && method === "GET") return response(usageRows);
    if (url.pathname.endsWith("/creator_agent_task_usage") && method === "POST") {
      usageRows.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return response(null, 204);
    }
    if (url.pathname.endsWith("/content_ideas") && method === "GET") return response([]);
    if (url.pathname.endsWith("/content_ideas") && method === "POST") {
      savedProjects += 1;
      return response(null, 204);
    }
    if (url.pathname.endsWith("/creator_agent_tasks") && method === "PATCH") {
      taskUpdates.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return response(null, 204);
    }
    throw new Error(`Unexpected test request: ${method} ${url.pathname}`);
  }));
  vi.mocked(askJson).mockImplementation(async (_prompt, _name, _schema, options) => {
    await options?.onProviderRequest?.();
    return makeGeneration() as never;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("runCreatorAgentAutomation", () => {
  it("records exact model-request usage and persists a completed project", async () => {
    const result = await runCreatorAgentAutomation({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key",
    });

    expect(result.status).toBe("completed");
    expect(result.processed).toBe(1);
    expect(askJson).toHaveBeenCalledTimes(1);
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({ request_index: 1, user_id: makeTask().user_id });
    expect(savedProjects).toBe(1);
    expect(taskUpdates.at(-1)).toMatchObject({ status: "completed" });
  });

  it("records every provider fallback attempt as a separate quota request", async () => {
    vi.mocked(askJson).mockImplementation(async (_prompt, _name, _schema, options) => {
      await options?.onProviderRequest?.();
      await options?.onProviderRequest?.();
      await options?.onProviderRequest?.();
      return makeGeneration() as never;
    });

    const result = await runCreatorAgentAutomation({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key",
    });

    expect(result.status).toBe("completed");
    expect(usageRows).toHaveLength(3);
    expect(usageRows.map((row) => row.request_index)).toEqual([1, 2, 3]);
  });

  it("processes a bounded batch of two queued tasks in one scheduled invocation", async () => {
    pendingTasks = [
      makeTask(),
      { ...makeTask(), id: "e6f301e6-6a4f-4e2b-87d5-bd78b8bb3b7a" },
    ];

    const result = await runCreatorAgentAutomation({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key",
    });

    expect(result.status).toBe("completed");
    expect(result.processed).toBe(2);
    expect(result.completed).toBe(2);
    expect(askJson).toHaveBeenCalledTimes(2);
    expect(savedProjects).toBe(2);
    expect(taskUpdates.filter((update) => update.status === "completed")).toHaveLength(2);
  });

  it("defers before calling the model when the daily request limit is already reached", async () => {
    usageRows = [{ id: "already-used" }];
    const result = await runCreatorAgentAutomation({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key",
      AI_DAILY_REQUEST_LIMIT: "1",
    });

    expect(result.status).toBe("retry_queued");
    expect(askJson).not.toHaveBeenCalled();
    expect(usageRows).toHaveLength(1);
    expect(taskUpdates.at(-1)).toMatchObject({ status: "queued", attempts: 0 });
  });

  it("records the bounded repair request as a second distinct model request", async () => {
    vi.mocked(askJson)
      .mockImplementationOnce(async (_prompt, _name, _schema, options) => {
        await options?.onProviderRequest?.();
        return { planIdeas: ["A", "B", "C"], items: [makeItem(0)] } as never;
      })
      .mockImplementationOnce(async (_prompt, _name, _schema, options) => {
        await options?.onProviderRequest?.();
        return makeGeneration() as never;
      });

    const result = await runCreatorAgentAutomation({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-test-key",
    });

    expect(result.status).toBe("completed");
    expect(askJson).toHaveBeenCalledTimes(2);
    expect(usageRows.map((row) => row.request_index)).toEqual([1, 2]);
    expect(savedProjects).toBe(1);
  });
});
