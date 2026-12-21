import { beforeEach, describe, expect, it, vi } from "vitest";
import { askJson } from "@/lib/ai.server";
import { Route } from "./api.subtitles";

vi.mock("@/lib/ai.server", () => ({
  askJson: vi.fn(),
}));

type HandlerFn = (ctx: { request: Request }) => Promise<Response>;

function getPostHandler(): HandlerFn {
  const server = Route.options.server as unknown as { handlers: { POST: HandlerFn } };
  return server.handlers.POST;
}

function createRateLimitStore() {
  const values = new Map<string, string>();
  return {
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
  };
}

function attachRuntimeEnv(request: Request, env: Record<string, unknown>): Request {
  Object.defineProperty(request, "runtime", {
    value: { cloudflare: { env } },
    configurable: true,
  });
  return request;
}

function createAudioForm(target = "none", size = 2048): FormData {
  const form = new FormData();
  form.append("audio", new File([new Uint8Array(size)], "chunk.wav", { type: "audio/wav" }));
  form.append("target", target);
  return form;
}

describe("POST /api/subtitles", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.mocked(askJson).mockReset();
    delete process.env["GROQ_API_KEY"];
  });

  it("returns 503 when GROQ_API_KEY is not configured", async () => {
    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: createAudioForm() }),
      { TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("GROQ_API_KEY"),
    });
  });

  it("returns 400 when the audio file is missing", async () => {
    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: new FormData() }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });

    expect(response.status).toBe(400);
  });

  it("returns 413 when the audio file exceeds the 24 MB limit", async () => {
    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", {
        method: "POST",
        body: createAudioForm("none", 24 * 1024 * 1024 + 1),
      }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });

    expect(response.status).toBe(413);
  });

  it("transcribes audio with Groq and returns timestamped segments", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "Enemy ganking mid lane.",
          segments: [
            { start: 1.5, end: 4.2, text: "Enemy ganking mid lane." },
            { start: 4.3, end: 6.1, text: "Watch out." },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", {
        method: "POST",
        body: createAudioForm(),
        headers: { "cf-connecting-ip": "203.0.113.10" },
      }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });
    const data = await response.json() as {
      segments: Array<{ start: number; end: number; text: string }>;
      sourceText: string;
    };

    expect(response.status).toBe(200);
    expect(data.sourceText).toBe("Enemy ganking mid lane.");
    expect(data.segments).toEqual([
      { start: 1.5, end: 4.2, text: "Enemy ganking mid lane." },
      { start: 4.3, end: 6.1, text: "Watch out." },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-groq-key");
    expect(init.method).toBe("POST");
  });

  it("translates the returned segments when a target language is selected", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "Enemy ganking mid lane.",
          segments: [{ start: 1, end: 3, text: "Enemy ganking mid lane." }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(askJson).mockResolvedValue({
      translations: ["ရန်သူ Mid Lane ကို ဝိုင်းတိုက်နေပြီ။"],
    } as never);

    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", {
        method: "POST",
        body: createAudioForm("my"),
        headers: { "cf-connecting-ip": "203.0.113.11" },
      }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });
    const data = await response.json() as { segments: Array<{ text: string }> };

    expect(response.status).toBe(200);
    expect(data.segments).toEqual([{ start: 1, end: 3, text: "ရန်သူ Mid Lane ကို ဝိုင်းတိုက်နေပြီ။" }]);
    expect(askJson).toHaveBeenCalledTimes(1);
  });

  it("returns 429 when Groq rate-limits the transcription request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("rate limit exceeded", { status: 429 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", {
        method: "POST",
        body: createAudioForm(),
        headers: { "cf-connecting-ip": "203.0.113.12" },
      }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("Groq Free Tier limit"),
    });
  });

  it("returns 422 when Groq does not provide any speech segments", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: "", segments: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const request = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", {
        method: "POST",
        body: createAudioForm(),
        headers: { "cf-connecting-ip": "203.0.113.13" },
      }),
      { GROQ_API_KEY: "test-groq-key", TIKTOK_SESSIONS: createRateLimitStore() },
    );

    const response = await getPostHandler()({ request });

    expect(response.status).toBe(422);
  });
});
