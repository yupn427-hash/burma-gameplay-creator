import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, normalizeApiKey } from "./api.subtitles";

type HandlerFn = (ctx: { request: Request }) => Promise<Response>;

function getPostHandler(): HandlerFn {
  const server = Route.options.server as unknown as { handlers: { POST: HandlerFn } };
  return server.handlers.POST;
}

function attachRuntimeEnv(request: Request, env: Record<string, unknown>): Request {
  Object.defineProperty(request, "runtime", {
    value: { cloudflare: { env } },
    configurable: true,
  });
  return request;
}

describe("normalizeApiKey", () => {
  it("strips surrounding quotes, whitespace, and Bearer prefix", () => {
    expect(normalizeApiKey('  "Bearer AIzaTestKey123"  ')).toBe("AIzaTestKey123");
    expect(normalizeApiKey(" 'AIzaQuotedKey' ")).toBe("AIzaQuotedKey");
    expect(normalizeApiKey("Bearer test-token")).toBe("test-token");
    expect(normalizeApiKey("   ")).toBe("");
    expect(normalizeApiKey(undefined)).toBe("");
  });
});

describe("POST /api/subtitles", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env["GROQ_API_KEY"];
    delete process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEY_BACKUP"];
  });

  it("returns 503 when neither GROQ_API_KEY, GEMINI_API_KEY, nor Workers AI is configured", async () => {
    const form = new FormData();
    form.append("audio", new File([new Uint8Array(1024)], "chunk.wav", { type: "audio/wav" }));
    const req = attachRuntimeEnv(new Request("http://localhost/api/subtitles", { method: "POST", body: form }), {});
    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(503);
    const body = await res.json() as { error?: string };
    expect(body.error).toContain("GEMINI_API_KEY");
  });

  it("transcribes and translates using Gemini fallback and applies chunk offsetSeconds", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      sourceText: "Enemy ganking mid lane.",
                      segments: [
                        { start: 1.5, end: 4.2, text: "ရန်သူ Mid Lane ကို ဝိုင်းတိုက်နေပြီ။" },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk-1.wav", { type: "audio/wav" }));
    form.append("target", "my");
    form.append("offsetSeconds", "150");
    form.append("allowEmpty", "1");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: '  "Bearer test-gemini-key"  ' },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(200);
    const data = await res.json() as { segments: Array<{ start: number; end: number; text: string }>; provider: string };
    expect(data.provider).toBe("gemini");
    expect(data.segments).toEqual([
      { start: 151.5, end: 154.2, text: "ရန်သူ Mid Lane ကို ဝိုင်းတိုက်နေပြီ။" },
    ]);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-gemini-key");
  });

  it("retries with GEMINI_API_KEY_BACKUP when the primary key fails with API_KEY_INVALID", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              status: "INVALID_ARGUMENT",
              message: "API key not valid. Please pass a valid API key.",
              details: [{ reason: "API_KEY_INVALID" }],
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ sourceText: "Let's push!", segments: [{ start: 0, end: 2, text: "Push လိုက်ရအောင်!" }] }) }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk.wav", { type: "audio/wav" }));
    form.append("target", "my");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: "bad-key", GEMINI_API_KEY_BACKUP: "backup-key" },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new Headers(secondInit.headers).get("x-goog-api-key")).toBe("backup-key");
  });

  it("falls back to another Gemini model when the configured model returns 404", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Model not found" } }), { status: 404 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ sourceText: "Hello", segments: [{ start: 0, end: 1.5, text: "Hello" }] }) }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk.wav", { type: "audio/wav" }));
    form.append("target", "none");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: "valid-key", GEMINI_MODEL_FAST: "gemini-nonexistent-model" },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("gemini-3.5-flash-lite");
  });

  it("falls back to Cloudflare Workers AI whisper + translation when Gemini returns API_KEY_INVALID", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message: "API key not valid.",
            details: [{ reason: "API_KEY_INVALID" }],
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const aiRun = vi.fn()
      .mockResolvedValueOnce({
        text: "Watch out top lane",
        vtt: "WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nWatch out top lane\n",
      })
      .mockResolvedValueOnce({
        response: JSON.stringify({ translations: ["Top Lane ကို သတိထားပါ။"] }),
      });

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk.wav", { type: "audio/wav" }));
    form.append("target", "my");
    form.append("offsetSeconds", "60");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: "invalid-key", AI: { run: aiRun } },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(200);
    const data = await res.json() as { provider: string; segments: Array<{ start: number; end: number; text: string }> };
    expect(data.provider).toBe("cloudflare");
    expect(data.segments).toEqual([{ start: 61, end: 63.5, text: "Top Lane ကို သတိထားပါ။" }]);
    expect(aiRun).toHaveBeenCalledTimes(2);
    expect(aiRun.mock.calls[0]?.[0]).toBe("@cf/openai/whisper-large-v3-turbo");
    expect(aiRun.mock.calls[1]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
  });

  it("returns redacted error hint when Gemini rejects an HTTP referrer-restricted key without fallback", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            status: "PERMISSION_DENIED",
            message: "Requests from referer <empty> are blocked for key AIzaSecretLeak12345678.",
          },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk.wav", { type: "audio/wav" }));
    form.append("target", "my");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: "restricted-key" },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(502);
    const data = await res.json() as { error?: string };
    expect(data.error).toContain("Website Referrer");
    expect(data.error).not.toContain("AIzaSecretLeak");
  });

  it("returns empty segments cleanly for silent chunks when allowEmpty=1", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ sourceText: "", segments: [] }) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2048)], "chunk-2.wav", { type: "audio/wav" }));
    form.append("target", "none");
    form.append("offsetSeconds", "300");
    form.append("allowEmpty", "1");

    const req = attachRuntimeEnv(
      new Request("http://localhost/api/subtitles", { method: "POST", body: form }),
      { GEMINI_API_KEY: "test-gemini-key" },
    );

    const res = await getPostHandler()({ request: req });
    expect(res.status).toBe(200);
    const data = await res.json() as { segments: unknown[] };
    expect(data.segments).toEqual([]);
  });
});
