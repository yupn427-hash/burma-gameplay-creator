import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const voiceoverDelayMocks = vi.hoisted(() => ({ wait: vi.fn().mockResolvedValue(undefined) }));
const voiceoverMp3Mocks = vi.hoisted(() => ({ build: vi.fn(), convert: vi.fn() }));

vi.mock("@/lib/voiceover-audio-client", () => ({
  wrapGeminiResponseAsWav: vi.fn(() => new Blob([new Uint8Array(46)], { type: "audio/wav" })),
  splitVoiceoverScriptIntoThreeParts: vi.fn((script: string) => {
    const sentences = script.split(/(?<=[.!?။])\s+/u).map((part) => part.trim()).filter(Boolean);
    if (sentences.length === 3) return sentences as [string, string, string];
    const midpoint = Math.floor(script.length / 3);
    const secondMidpoint = Math.floor(script.length * 2 / 3);
    return [script.slice(0, midpoint).trim(), script.slice(midpoint, secondMidpoint).trim(), script.slice(secondMidpoint).trim()] as [string, string, string];
  }),
  waitForVoiceoverDelay: voiceoverDelayMocks.wait,
}));

vi.mock("@/lib/voiceover-mp3", () => ({
  buildVoiceoverMp3Bundle: voiceoverMp3Mocks.build,
  convertWavToMp3: voiceoverMp3Mocks.convert,
}));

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

function fastForwardTtsCooldowns() {
  const originalSetTimeout = window.setTimeout.bind(window);
  return vi.spyOn(window, "setTimeout").mockImplementation(((handler: TimerHandler, timeout?: number) => {
    if (typeof timeout === "number" && timeout >= 10_000) {
      queueMicrotask(() => {
        if (typeof handler === "function") handler();
      });
      return 0;
    }
    return originalSetTimeout(handler, timeout);
  }) as typeof window.setTimeout);
}

afterEach(() => {
  vi.restoreAllMocks();
});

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
    voiceoverDelayMocks.wait.mockReset().mockResolvedValue(undefined);
    voiceoverMp3Mocks.build.mockReset().mockImplementation(async () => ({
      combinedWav: new Blob([new Uint8Array(46)], { type: "audio/wav" }),
      partMp3: [1, 2, 3].map(() => new Blob(["mp3"], { type: "audio/mpeg" })),
      completeMp3: new Blob(["mp3"], { type: "audio/mpeg" }),
    }));
    voiceoverMp3Mocks.convert.mockReset().mockResolvedValue(new Blob(["mp3"], { type: "audio/mpeg" }));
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

  it("sends three sequential PCM requests and exposes three MP3 parts plus the combined MP3", async () => {
    const pcmBase64 = btoa(String.fromCharCode(0).repeat(24_000 * 2));
    const geminiResponse = { steps: [{ type: "model_output", content: [{ type: "audio", data: pcmBase64 }] }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Hello first section. Gaming second section. World third section." },
    });
    fireEvent.change(screen.getByLabelText(/Custom delivery direction/i), {
      target: { value: "Speak clearly and confidently at a fast pace." },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    const cooldownTimer = fastForwardTtsCooldowns();
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3), { timeout: 5000 });
    cooldownTimer.mockRestore();
    const requests = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)));
    expect(requests).toHaveLength(3);
    expect(requests.map((request) => request.action)).toEqual(["speak", "speak", "speak"]);
    expect(requests.map((request) => request.text).join(" ")).toContain("Hello first section. Gaming second section. World third section.");
    expect(requests[0]).toMatchObject({
      text: expect.stringContaining("Hello first section."),
      style: "energetic gaming narrator; Speak clearly and confidently at a fast pace.",
    });
    expect(voiceoverDelayMocks.wait).toHaveBeenCalledTimes(2);
    for (const [delay] of voiceoverDelayMocks.wait.mock.calls) {
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(25_000);
    }

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalled());
    expect(toastMocks.error.mock.calls).toEqual([]);
    expect(await screen.findByText(/Your audio is ready/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download part-1.mp3/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download part-2.mp3/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download part-3.mp3/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Download MP3/i })).toHaveAttribute("download", "complete.mp3");
  });

  it("waits 25 seconds and retries the same part after Gemini returns HTTP 503", async () => {
    const pcmBase64 = btoa(String.fromCharCode(0).repeat(24_000 * 2));
    const geminiResponse = { steps: [{ type: "model_output", content: [{ type: "audio", data: pcmBase64 }] }] };
    const busyResponse = new Response(JSON.stringify({
      error: "Gemini TTS is temporarily unavailable.",
      requestId: "voiceover-busy-503",
    }), {
      status: 503,
      headers: { "Content-Type": "application/json", "X-Request-ID": "voiceover-busy-503" },
    });
    const audioResponse = () => new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(busyResponse)
      .mockImplementation(() => Promise.resolve(audioResponse()));
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-retry-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။" },
    });
    const cooldownTimer = fastForwardTtsCooldowns();
    fireEvent.click(screen.getByRole("button", { name: /Generate voice-over/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4), { timeout: 5000 });
    cooldownTimer.mockRestore();
    const requests = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)));
    expect(requests[0].text).toBe(requests[1].text);
    expect(requests[2].text).not.toBe(requests[1].text);
    expect(requests[3].text).not.toBe(requests[2].text);

    expect(voiceoverDelayMocks.wait).toHaveBeenCalledTimes(3);
    for (const [delay] of voiceoverDelayMocks.wait.mock.calls) {
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(25_000);
    }
    expect(toastMocks.info).toHaveBeenCalledWith("Gemini is busy, retrying in 25 seconds...");
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalled());
    expect(toastMocks.error).not.toHaveBeenCalled();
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
});
