import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleVoiceoverPost } from "./api.voiceover";
import { askJson } from "@/lib/ai.server";

vi.mock("@/lib/ai.server", () => ({ askJson: vi.fn() }));

const validWav = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";

function makeRequest(body: unknown, apiKey = "test-gemini-key"): Request {
  const request = new Request("https://example.test/api/voiceover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  Object.defineProperty(request, "runtime", {
    configurable: true,
    value: { cloudflare: { env: apiKey ? { GEMINI_API_KEY: apiKey } : {} } },
  });
  return request;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.mocked(askJson).mockReset();
});

describe("Voice Over TTS API", () => {
  it("reviews a script with Gemini and removes findings without exact source evidence", async () => {
    vi.mocked(askJson).mockImplementationOnce(async () => ({
      findings: [
        { category: "naturalness", severity: "warning", evidence: "This line sounds awkward", explanation: "The phrase is unnatural.", recommendation: "Rewrite it for spoken flow." },
        { category: "repetition", severity: "suggestion", evidence: "This exact phrase is repeated", explanation: "This phrase repeats.", recommendation: "Remove one occurrence." },
      ],
      overall: "needs_review",
      summary: "One evidence-backed review item.",
    } as never));
    const source = "This is a sufficiently long voice-over script used to validate evidence matching. This exact phrase is repeated.";
    const response = await handleVoiceoverPost(makeRequest({ action: "review-script", text: source, language: "en" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      overall: "ready",
      findings: [{
        category: "repetition",
        evidence: "This exact phrase is repeated",
      }],
    });
    expect(askJson).toHaveBeenCalledWith(
      expect.stringContaining(source),
      "voiceover-script-qa",
      expect.objectContaining({ type: "object" }),
      expect.objectContaining({ onlyProvider: "gemini", cacheTtlSeconds: 0 }),
    );
  });

  it("instructs Burmese script generation to preserve gaming terms and names verbatim", async () => {
    vi.mocked(askJson).mockResolvedValueOnce({ script: "မင်္ဂလာပါ gamers။ Skill 1 ကို အသုံးပြုပြီး Damage တိုးစေပါမယ်။ ".repeat(4) } as never);
    const response = await handleVoiceoverPost(makeRequest({ action: "script", prompt: "Honor of Kings Xiao Qiao Skill 1 Damage", language: "my" }));
    expect(response.status).toBe(200);
    const [prompt] = vi.mocked(askJson).mock.calls[0] as unknown as [string];
    expect(prompt).toContain("Preserve supplied game, hero, player, map, item, skill, ability names and proper nouns exactly");
    expect(prompt).toContain("Skill 1");
    expect(prompt).toContain("Damage");
    expect(prompt).toContain("DEF");
  });

  it("returns actionable Gemini authentication errors instead of the generic script error", async () => {
    vi.mocked(askJson).mockRejectedValueOnce(new Error("AI Provider ချိတ်ဆက်ခွင့် မရပါ။ Cloudflare Secrets ထဲရှိ သက်ဆိုင်ရာ API key ကို စစ်ဆေးပါ။"));
    const response = await handleVoiceoverPost(makeRequest({ action: "script", prompt: "Explain Xiao Qiao gameplay", language: "my" }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "AI Provider ချိတ်ဆက်ခွင့် မရပါ။ Cloudflare Secrets ထဲရှိ သက်ဆိုင်ရာ API key ကို စစ်ဆေးပါ။",
    });
  });

  it("returns actionable Gemini model errors instead of the generic script error", async () => {
    vi.mocked(askJson).mockRejectedValueOnce(new Error("သတ်မှတ်ထားသော AI model ကို မတွေ့ပါ။ Provider model ID နှင့် account access ကို စစ်ဆေးပါ။"));
    const response = await handleVoiceoverPost(makeRequest({ action: "script", prompt: "Explain Xiao Qiao gameplay", language: "my" }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: "သတ်မှတ်ထားသော AI model ကို မတွေ့ပါ။ Provider model ID နှင့် account access ကို စစ်ဆေးပါ။",
    });
  });

  it("returns actionable Gemini quota errors instead of the generic script error", async () => {
    vi.mocked(askJson).mockRejectedValueOnce(new Error("AI အသုံးပြုမှု များနေပါသည်။ ၁ မိနစ်ခန့်စောင့်ပြီး ပြန်ကြိုးစားပါ။"));
    const response = await handleVoiceoverPost(makeRequest({ action: "script", prompt: "Explain Xiao Qiao gameplay", language: "my" }));
    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      error: "AI အသုံးပြုမှု များနေပါသည်။ ၁ မိနစ်ခန့်စောင့်ပြီး ပြန်ကြိုးစားပါ။",
    });
  });

  it("rejects short scripts before making an AI review request", async () => {
    const response = await handleVoiceoverPost(makeRequest({ action: "review-script", text: "Too short", language: "en" }));
    expect(response.status).toBe(400);
    expect(askJson).not.toHaveBeenCalled();
  });

  it("reports Gemini key configuration without exposing the key or calling Gemini", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleVoiceoverPost(makeRequest({ action: "diagnostics" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      checks: [{
        id: "gemini-key",
        status: "pass",
        message: expect.stringContaining("configured"),
      }],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a missing Gemini key as a confirmed configuration failure", async () => {
    const response = await handleVoiceoverPost(makeRequest({ action: "diagnostics" }, ""));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      checks: [{ id: "gemini-key", status: "fail", message: expect.stringContaining("missing") }],
    });
  });
  it("transcribes WAV with Gemini 3.8 Flash and validates exact script/transcript evidence", async () => {
    const transcript = "မင်္ဂလာပါ gamers";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        transcript,
        findings: [{
          category: "substitution", severity: "warning",
          evidence: "မင်္ဂလာပါ gamers", heard: transcript,
          explanation: "A word may have been pronounced differently.",
          recommendation: "Listen to this phrase and regenerate if needed.",
        }],
        overall: "needs_review", summary: "One possible pronunciation issue.",
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleVoiceoverPost(makeRequest({
      action: "pronunciation-qa", language: "mixed",
      text: "မင်္ဂလာပါ gamers", audioBase64: validWav,
    }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      transcript,
      overall: "needs_review",
      findings: [{ evidence: "မင်္ဂလာပါ gamers", heard: transcript }],
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(JSON.parse(String(init.body)).contents[0].parts[1].inlineData).toMatchObject({
      mimeType: "audio/wav", data: validWav,
    });
  });

  it("rejects invalid pronunciation WAV data before contacting Gemini", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleVoiceoverPost(makeRequest({
      action: "pronunciation-qa", text: "Hello world", audioBase64: "bm90LWF3YQ==",
    }));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a request that exceeds the per-chunk character limit before contacting Gemini", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleVoiceoverPost(makeRequest({
      action: "speak",
      text: "a".repeat(4_001),
    }));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a clear configuration error when the Gemini key is missing", async () => {
    const response = await handleVoiceoverPost(makeRequest({
      action: "speak",
      text: "Hello voice over",
    }, ""));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("GEMINI_API_KEY"),
    });
  });

  it("sends one bounded chunk to Gemini and forwards only its WAV response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }],
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleVoiceoverPost(makeRequest({
      action: "speak",
      text: "The exact words that the creator wants the narrator to speak.",
      language: "en",
      voice: "Kore",
      style: "friendly conversational creator",
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    const requestBody = JSON.parse(String(init.body));
    expect(requestBody.contents[0].parts[0].text).toBe("The exact words that the creator wants the narrator to speak.");
    expect(requestBody.contents[0].parts[0].speechMetadata).toEqual({ style: "friendly conversational creator" });
    expect(requestBody.contents[0].parts[0].text).not.toContain("Friendly creator");
    expect(requestBody.contents[0].parts[0].text).not.toContain("friendly conversational creator");
    expect(requestBody.generationConfig.responseModalities).toEqual(["AUDIO"]);
    expect(requestBody.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Kore");
    await expect(response.json()).resolves.toMatchObject({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }],
    });
  });

  it("maps Gemini quota exhaustion to HTTP 429 without a fallback provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("quota exceeded", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await handleVoiceoverPost(makeRequest({
      action: "speak",
      text: "Hello voice over",
    }));
    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
