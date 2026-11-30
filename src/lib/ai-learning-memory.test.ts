import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAiLearningMemoryContext, storeAiLearningLessons } from "./ai-learning-memory";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shared AI learning memory", () => {
  it("stores only sanitized, reusable reviewer lessons through the privileged RPC", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toContain("/rest/v1/rpc/record_ai_learning_memory");
      expect(init?.method).toBe("POST");
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await storeAiLearningLessons({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
    }, "ideas", [
      "Always preserve the selected language and exact JSON output schema in every generated response.",
      "Check the selected game identity before making game-specific gameplay recommendations.",
    ], 4);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(String(call[1]?.body)));
    expect(bodies.some((body) => body.p_task === "*")).toBe(true);
    expect(bodies.some((body) => body.p_task === "ideas")).toBe(true);
    expect(bodies.every((body) => body.p_confidence === 0.72)).toBe(true);
  });

  it("loads task-specific and general lessons for use by every provider", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const rows = url.includes("task=eq.ideas")
        ? [{ id: "1", task: "ideas", lesson: "Verify the exact game before giving game-specific advice.", confidence: 0.72, evidence_count: 3, tags: [] }]
        : [{ id: "2", task: "*", lesson: "Keep the requested output language consistent.", confidence: 0.82, evidence_count: 5, tags: [] }];
      return new Response(JSON.stringify(rows), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const context = await loadAiLearningMemoryContext({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
    }, "ideas");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(context).toContain("Verify the exact game");
    expect(context).toContain("Keep the requested output language");
    expect(context).toContain("shared across providers");
  });

  it("does not store low-confidence audit suggestions", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await storeAiLearningLessons({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
    }, "ideas", ["A reusable lesson that should not be stored from a very weak audit."], 2);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
