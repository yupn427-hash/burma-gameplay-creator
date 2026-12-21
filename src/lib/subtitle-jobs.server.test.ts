import { beforeEach, describe, expect, it, vi } from "vitest";
import { transcribeSubtitleAudio } from "./subtitle-jobs.server";

const audioBytes = new Uint8Array(1024).buffer;

function geminiResponse(text = "Enemy ganking mid lane.") {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify({
      sourceText: text,
      segments: [{ start: 1.5, end: 4.2, text }],
    }) }] } }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("transcribeSubtitleAudio provider fallback", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses Groq first when its key is configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      text: "Enemy ganking mid lane.",
      segments: [{ start: 1.5, end: 4.2, text: "Enemy ganking mid lane." }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await transcribeSubtitleAudio(audioBytes, "audio/webm", { GROQ_API_KEY: ' "Bearer groq-test-key" ' });
    expect(result.segments).toEqual([{ start: 1.5, end: 4.2, text: "Enemy ganking mid lane." }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer groq-test-key");
  });

  it("falls back to Gemini when Groq rate-limits", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("rate limited", { status: 429 })).mockResolvedValueOnce(geminiResponse());
    vi.stubGlobal("fetch", fetchMock);
    const result = await transcribeSubtitleAudio(audioBytes, "audio/webm", {
      GROQ_API_KEY: "groq-test-key", GEMINI_API_KEY: ' "Bearer gemini-test-key" ', GEMINI_MODEL_FAST: "gemini-test-model",
    });
    expect(result.sourceText).toBe("Enemy ganking mid lane.");
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain("/models/gemini-test-model:generateContent");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("gemini-test-key");
  });

  it("retries the Gemini backup key after the primary key is invalid", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { details: [{ reason: "API_KEY_INVALID" }] } }), { status: 400 }))
      .mockResolvedValueOnce(geminiResponse("Let's push!"));
    vi.stubGlobal("fetch", fetchMock);
    const result = await transcribeSubtitleAudio(audioBytes, "audio/webm", {
      GEMINI_API_KEY: "invalid-primary-key", GEMINI_API_KEY_BACKUP: "Bearer backup-gemini-key",
    });
    expect(result.segments[0]?.text).toBe("Let's push!");
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("backup-gemini-key");
  });

  it("falls back to Cloudflare Workers AI when Gemini is unavailable", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("quota", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const ai = { run: vi.fn().mockResolvedValue({ vtt: "WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nWatch out top lane\n" }) };
    const result = await transcribeSubtitleAudio(audioBytes, "audio/webm", { GEMINI_API_KEY: "gemini-test-key", AI: ai });
    expect(result.segments).toEqual([{ start: 1, end: 3.5, text: "Watch out top lane" }]);
    expect(ai.run).toHaveBeenCalledWith("@cf/openai/whisper-large-v3-turbo", expect.objectContaining({ audio: expect.any(String) }));
  });

  it("fails with an actionable configuration error when no provider is configured", async () => {
    await expect(transcribeSubtitleAudio(audioBytes, "audio/webm", {})).rejects.toThrow(/GROQ_API_KEY, GEMINI_API_KEY သို့မဟုတ် Cloudflare Workers AI binding/);
  });
});
