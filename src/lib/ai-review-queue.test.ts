import { afterEach, describe, expect, it, vi } from "vitest";
import { redactAiReviewText, runDailyAiReview } from "./ai-review-queue";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("automatic AI critic", () => {
  it("redacts identifiers and credentials before audit storage", () => {
    const result = redactAiReviewText({
      email: "creator@example.com",
      phone: "+1 555 123 4567",
      token: "Bearer abcdefghijklmnopqrstuvwxyz",
      api_key: "AIza1234567890123456789012345",
    });
    expect(result).toContain("[redacted-email]");
    expect(result).toContain("[redacted-phone]");
    expect(result).toContain("[redacted-secret]");
    expect(result).not.toContain("creator@example.com");
    expect(result).not.toContain("AIza1234567890123456789012345");
  });

  it("audits a bounded batch, stores findings, and stops when the queue is empty", async () => {
    const rows = [
      { id: 101, task: "ideas", review_payload: "{\"prompt\":\"Give ideas\",\"answer\":\"Idea A\"}" },
      { id: 102, task: "content-package", review_payload: "{\"prompt\":\"Create a script\",\"answer\":\"Hook\"}" },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/rest/v1/ai_review_queue?select=")) {
        return new Response(JSON.stringify(fetchMock.mock.calls.filter((call) => String(call[0]).includes("/rest/v1/ai_review_queue?select=")).length === 1 ? rows : []), { status: 200 });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: rows.map((row) => ({ id: row.id, rating: 4, passed: true, issues: [], promptSuggestions: ["Always preserve the selected language and exact JSON output schema in every generated response."], summary: "Good structure" })) }) }] } }] }), { status: 200 });
      }
      if (url.includes("/rest/v1/ai_review_queue?id=eq.")) return new Response(null, { status: 204 });
      if (url.includes("/rest/v1/rpc/record_ai_learning_memory")) return new Response(null, { status: 204 });
      if (url.includes("/rest/v1/ai_review_queue?created_at=lt.")) return new Response(null, { status: 204 });
      throw new Error("Unexpected request: " + url + " " + String(init?.method || "GET"));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runDailyAiReview({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-test-key",
      GEMINI_API_KEY: "server-only-test-key",
      GEMINI_MODEL_REASONING: "gemini-reasoning-test",
    }, 1);

    expect(result).toMatchObject({ audited: 2, batches: 1, limitReached: true });
    expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes("generativelanguage.googleapis.com"))).toHaveLength(1);
    expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes("/rest/v1/ai_review_queue?id=eq."))).toHaveLength(2);
    expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes("/rest/v1/rpc/record_ai_learning_memory"))).toHaveLength(2);
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("?created_at=lt."))).toBe(true);
  });

  it("does not call external services when required secrets are absent", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await runDailyAiReview({});
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
