import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const voiceoverMp3Mocks = vi.hoisted(() => ({ build: vi.fn() }));
const voiceoverAudioClientMocks = vi.hoisted(() => ({ assertLimit: vi.fn() }));

vi.mock("@/lib/voiceover-mp3", () => ({
  buildVoiceoverMp3Bundle: voiceoverMp3Mocks.build,
  convertWavToMp3: vi.fn(),
}));

function createGeminiPcmResponse(): Response {
  const payload = {
    steps: [{ type: "model_output", content: [{ type: "audio", data: btoa(String.fromCharCode(0, 0)) }] }],
  };
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function stubVoiceoverObjectUrls(): void {
  const NativeURL = globalThis.URL;
  let sequence = 0;
  class URLWithObjectUrls extends NativeURL {}
  Object.defineProperty(URLWithObjectUrls, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => `blob:voiceover-test-${++sequence}`),
  });
  vi.stubGlobal("URL", URLWithObjectUrls);
}

async function flushVoiceoverMicrotasks(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

function createVoiceoverMp3Bundle() {
  const combinedWav = new Blob([new Uint8Array(46)], { type: "audio/wav" });
  const partMp3 = Array.from({ length: 3 }, () =>
    new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }),
  );
  const completeMp3 = new Blob([new Uint8Array([4, 5, 6])], { type: "audio/mpeg" });
  return { combinedWav, partMp3, completeMp3 };
}

vi.mock("@/lib/voiceover-audio-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/voiceover-audio-client")>();
  return {
    ...actual,
    assertVoiceoverWavPartsWithinLimit: voiceoverAudioClientMocks.assertLimit,
  };
});

vi.mock("@/lib/voiceover-storage", () => ({
  deleteVoiceoverAudio: vi.fn().mockResolvedValue(undefined),
  loadVoiceoverAudio: vi.fn().mockResolvedValue(null),
  loadVoiceoverProjects: vi.fn().mockResolvedValue([]),
  saveVoiceoverAudio: vi.fn().mockResolvedValue(undefined),
  saveVoiceoverProjects: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/voiceover-audio-editor", () => ({
  getVoiceoverWaveform: vi.fn().mockResolvedValue([]),
  processVoiceoverWav: vi.fn().mockResolvedValue(new Blob([new Uint8Array(46)], { type: "audio/wav" })),
  splitVoiceoverWav: vi.fn().mockResolvedValue([
    new Blob([new Uint8Array(46)], { type: "audio/wav" }),
    new Blob([new Uint8Array(46)], { type: "audio/wav" }),
  ]),
}));

vi.mock("sonner", () => ({ toast: toastMocks }));

vi.mock("@/components/app/ui", () => ({
  PageHeader: ({ title, desc }: { title: string; desc: string }) => (
    <header><h1>{title}</h1><p>{desc}</p></header>
  ),
  seo: () => ({}),
  useUiLanguage: () => "en",
  NeonLoading: () => null,
}));

let Page: typeof import("./voiceover").Page;
let estimateVoiceoverSeconds: typeof import("./voiceover").estimateVoiceoverSeconds;

beforeAll(async () => {
  const voiceoverModule = await import("./voiceover");
  Page = voiceoverModule.Page;
  estimateVoiceoverSeconds = voiceoverModule.estimateVoiceoverSeconds;
});

describe("Voice Over Studio", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    voiceoverAudioClientMocks.assertLimit.mockImplementation(() => undefined);
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    toastMocks.info.mockClear();
    window.localStorage.clear();
  });

  it("renders four gaming templates and inserts the selected template", () => {
    render(<Page />);

    expect(screen.getAllByRole("button", { name: /1v4 Clutch Moment|Gameplay Intro|Victory Celebration|Hero \/ Character Showcase/ })).toHaveLength(4);
    const clutchTemplate = screen.getByRole("button", { name: /1v4 Clutch Moment/ });
    const introTemplate = screen.getByRole("button", { name: /Gameplay Intro/ });
    fireEvent.click(clutchTemplate);

    const editor = screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement;
    expect(editor.value).toContain("ဒီအချိန်မှာ");
    expect(clutchTemplate).toHaveAttribute("aria-pressed", "true");
    expect(clutchTemplate).toHaveTextContent("Selected");
    expect(introTemplate).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(introTemplate);
    expect(introTemplate).toHaveAttribute("aria-pressed", "true");
    expect(clutchTemplate).toHaveAttribute("aria-pressed", "false");
    expect(editor.value).toContain("မင်္ဂလာပါ");
    expect(screen.getByText(/20,000 characters/i)).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: "My custom script" } });
    expect(introTemplate).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Selected")).not.toBeInTheDocument();
  });

  it("shows five ready-made Hero templates immediately without an AI request", async () => {
    const generatedScript = "A complete Honor of Kings hero narration with practical teaching points.";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ script: generatedScript }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Search or enter a Hero/i), {
      target: { value: "Xiao Qiao" },
    });

    const template = await screen.findByRole("button", { name: /Skill & Combo Mastery/i });
    expect(screen.getByRole("button", { name: /Complete Hero Breakdown/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ranked Match Strategy/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Advanced Positioning & Mistakes/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Counters & Team Synergy/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(template);
    expect(template).toHaveAttribute("aria-pressed", "true");
    const prompt = (screen.getByLabelText(/Video prompt/i) as HTMLTextAreaElement).value;
    expect(prompt).toContain("Hero: Xiao Qiao");
    expect(prompt).toContain("Skill & Combo Mastery");
    expect(prompt).toContain("Teach practical ability usage and combo decision-making");
    expect(prompt.length).toBeLessThanOrEqual(1200);
    expect((screen.getByLabelText(/Script length/i) as HTMLSelectElement).value).toBe("five-minute");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Generate script from prompt/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "script",
      language: "en",
      length: "five-minute",
      prompt,
    });
    expect((screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement).value).toBe(generatedScript);
  });

  it("uses the existing Gemini script API contract", async () => {
    const generatedScript = "This is a generated gaming narration script with enough content for the editor.";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ script: generatedScript }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Video prompt/i), {
      target: { value: "Create a gaming highlight narration" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate script from prompt/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(request.method).toBe("POST");
    expect(JSON.parse(String(request.body))).toMatchObject({
      action: "script",
      language: "en",
      length: "standard",
      prompt: "Create a gaming highlight narration",
    });
    expect((screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement).value).toBe(generatedScript);
  });

  it("organizes a script into four spoken sections without adding spoken headings", async () => {
    const source = "This is a long enough script paragraph for a clear opening hook with context and a promise.\n\nThe main story explains the gameplay choices and the reasoning behind them in detail.\n\nThe climax describes the most important decision and its consequences in the match.\n\nThe ending summarizes the lesson and gives viewers a practical takeaway.";
    const structured = "Opening hook with a clear promise for the viewer.\n\nThe main story explains the gameplay choices and the reasoning behind each decision.\n\nThe climax focuses on the decisive team fight and the turning point.\n\nThe ending summarizes the lesson and gives viewers a practical takeaway.";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ script: structured }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: source } });
    fireEvent.click(screen.getByRole("button", { name: /Organize into Hook \/ Main Story \/ Climax \/ Ending/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "structure-script",
      language: "en",
      text: source,
    });
    expect((screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement).value).toBe(structured);
    expect(screen.getByRole("combobox", { name: /Select paragraph/i })).toHaveTextContent("Hook");
  });

  it("rewrites only the selected script paragraph", async () => {
    const source = "First paragraph with a clear point and enough detail for spoken narration.\n\nSecond paragraph remains unchanged and explains the next gameplay idea.";
    const rewritten = "The opening paragraph now sounds more natural, direct, and engaging for a spoken gaming narration.";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ script: rewritten }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: source } });
    fireEvent.click(screen.getByRole("button", { name: /Rewrite selected paragraph/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "rewrite-paragraph",
      text: "First paragraph with a clear point and enough detail for spoken narration.",
    });
    expect((screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement).value).toContain(rewritten);
    expect((screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement).value).toContain("Second paragraph remains unchanged");
  });

  it("inserts official speech cues at the selected script cursor", async () => {
    render(<Page />);
    const editor = screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "Hello world" } });
    editor.setSelectionRange(5, 5);
    fireEvent.click(screen.getByRole("button", { name: /Short pause/i }));

    await waitFor(() => expect(editor.value).toBe("Hello <short pause> world"));
  });

  it("shows the server request ID when voice generation fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: "Temporary Gemini TTS failure",
      requestId: "voiceover-test-request-123",
    }), {
      status: 502,
      headers: {
        "Content-Type": "application/json",
        "X-Request-ID": "voiceover-test-request-123",
      },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Hello gaming world" },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(toastMocks.error).toHaveBeenCalledWith(
        expect.stringContaining("voiceover-test-request-123"),
      );
    });
  });

  it("aborts an in-flight script generation request when cancelled", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Video prompt/i), {
      target: { value: "Create a gaming highlight narration" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate script from prompt/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: /Cancel generation/i }));

    await waitFor(() => {
      const request = fetchMock.mock.calls[0][1] as RequestInit;
      expect(request.signal?.aborted).toBe(true);
      expect(screen.getByRole("button", { name: /Generate script from prompt/i })).not.toBeDisabled();
    });
  });

  it("estimates Burmese, English and mixed-language speech duration", () => {
    expect(estimateVoiceoverSeconds("မင်္ဂလာပါ".repeat(8), "my")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("one two three four five six", "en")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("မင်္ဂလာပါ hello gaming", "mixed")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("", "my")).toBe(0);
  });

  it("runs all three Gemini TTS parts sequentially, enforces the 25-second cooldown, and exposes every MP3 download", async () => {
    stubVoiceoverObjectUrls();
    const requestTimes: number[] = [];
    const requestBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestTimes.push(Date.now());
      requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return createGeminiPcmResponse();
    });
    vi.stubGlobal("fetch", fetchMock);
    const bundle = createVoiceoverMp3Bundle();
    voiceoverMp3Mocks.build.mockResolvedValue(bundle);

    try {
      render(<Page />);
      const editor = screen.getByLabelText(/Voice-over script/i);
      fireEvent.change(editor, {
        target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
      });
      const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
      await waitFor(() => expect(generateButton).not.toBeDisabled());
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);

      await act(async () => {
        fireEvent.click(generateButton);
        await vi.runAllTimersAsync();
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(requestTimes).toEqual([1_000_000, 1_025_000, 1_050_000]);
      expect(requestBodies).toHaveLength(3);
      expect(requestBodies.every((body) => body.action === "speak")).toBe(true);
      expect(requestBodies.map((body) => body.text).every((part) => typeof part === "string" && part.length > 0)).toBe(true);
      expect(new Set(requestBodies.map((body) => body.text)).size).toBe(3);
      expect(voiceoverMp3Mocks.build).toHaveBeenCalledTimes(1);
      expect(voiceoverMp3Mocks.build).toHaveBeenCalledWith(
        expect.arrayContaining([expect.any(Blob), expect.any(Blob), expect.any(Blob)]),
        expect.any(AbortSignal),
      );
      expect(screen.getByRole("link", { name: /Download part-1\.mp3/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Download part-2\.mp3/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Download part-3\.mp3/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Download MP3/i })).toHaveAttribute("download", "complete.mp3");
      expect(toastMocks.success).toHaveBeenCalledWith("Three-part voice-over and complete.mp3 are ready.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops before the next Gemini request when cumulative WAV size exceeds 24 MB", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createGeminiPcmResponse());
    vi.stubGlobal("fetch", fetchMock);
    voiceoverAudioClientMocks.assertLimit.mockImplementation((wavParts: Blob[]) => {
      if (wavParts.length === 2) {
        throw new Error("The combined WAV exceeds the 24 MB local processing limit.");
      }
    });

    try {
      render(<Page />);
      fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
        target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
      });
      const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
      await waitFor(() => expect(generateButton).not.toBeDisabled());
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);

      await act(async () => {
        fireEvent.click(generateButton);
        await vi.runAllTimersAsync();
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });

      await waitFor(() => expect(voiceoverAudioClientMocks.assertLimit).toHaveBeenCalledTimes(2));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(voiceoverMp3Mocks.build).not.toHaveBeenCalled();
      expect(toastMocks.error).toHaveBeenCalledWith(
        expect.stringContaining("combined WAV exceeds the 24 MB local processing limit"),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a Gemini 503 on the same part after 25 seconds before requesting the next part", async () => {
    stubVoiceoverObjectUrls();
    const requestTimes: number[] = [];
    const requestBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestTimes.push(Date.now());
      requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (requestTimes.length === 1) {
        return new Response(JSON.stringify({ error: "Gemini is busy" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return createGeminiPcmResponse();
    });
    vi.stubGlobal("fetch", fetchMock);
    voiceoverMp3Mocks.build.mockResolvedValue(createVoiceoverMp3Bundle());

    try {
      render(<Page />);
      fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
        target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
      });
      const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
      await waitFor(() => expect(generateButton).not.toBeDisabled());
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);

      await act(async () => {
        fireEvent.click(generateButton);
        await vi.runAllTimersAsync();
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(requestTimes).toEqual([1_000_000, 1_025_000, 1_050_000, 1_075_000]);
      expect(requestBodies[0].text).toBe(requestBodies[1].text);
      expect(requestBodies[1].text).not.toBe(requestBodies[2].text);
      expect(toastMocks.info).toHaveBeenCalledWith("Gemini is busy, retrying in 25 seconds...");
      expect(toastMocks.success).toHaveBeenCalledWith("Three-part voice-over and complete.mp3 are ready.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops after exactly three failed 503 attempts and does not request later parts", async () => {
    const requestTimes: number[] = [];
    const fetchMock = vi.fn(async () => {
      requestTimes.push(Date.now());
      return new Response(JSON.stringify({ error: "Gemini is busy" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      render(<Page />);
      fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
        target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
      });
      const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
      await waitFor(() => expect(generateButton).not.toBeDisabled());
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);

      await act(async () => {
        fireEvent.click(generateButton);
        await vi.runAllTimersAsync();
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(requestTimes).toEqual([1_000_000, 1_025_000, 1_050_000]);
      expect(voiceoverMp3Mocks.build).not.toHaveBeenCalled();
      expect(toastMocks.error).toHaveBeenCalledWith(expect.stringContaining("Gemini is busy"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels during the cooldown without issuing the next Gemini request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createGeminiPcmResponse());
    vi.stubGlobal("fetch", fetchMock);

    try {
      render(<Page />);
      fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
        target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
      });
      const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
      await waitFor(() => expect(generateButton).not.toBeDisabled());
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);

      await act(async () => {
        fireEvent.click(generateButton);
        for (let index = 0; index < 12; index += 1) await Promise.resolve();
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Part 1\/3 complete\. Waiting 25 seconds/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Cancel generation/i }));
      await flushVoiceoverMicrotasks();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(toastMocks.info).toHaveBeenCalledWith("Voice generation cancelled.");
      expect(voiceoverMp3Mocks.build).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts an in-flight Gemini TTS request and does not continue to another part", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        }, { once: true });
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<Page />);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const requestSignal = (fetchMock.mock.calls[0][1] as RequestInit).signal;
    fireEvent.click(screen.getByRole("button", { name: /Cancel generation/i }));
    await flushVoiceoverMicrotasks();

    expect(requestSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(voiceoverMp3Mocks.build).not.toHaveBeenCalled();
    expect(toastMocks.info).toHaveBeenCalledWith("Voice generation cancelled.");
  });

});
