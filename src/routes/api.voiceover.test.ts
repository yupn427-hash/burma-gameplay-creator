import { afterEach, describe, expect, it, vi } from "vitest";
import { handleVoiceoverPost } from "./api.voiceover";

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

describe("Voice Over TTS API", () => {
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
      text: "မင်္ဂလာပါ gamers",
      language: "mixed",
      voice: "Kore",
      style: "natural Burmese narrator",
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    const requestBody = JSON.parse(String(init.body));
    expect(requestBody.contents[0].parts[0].text).toBe("natural Burmese narrator\n\nမင်္ဂလာပါ gamers");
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
