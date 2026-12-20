import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const voiceoverStorageMocks = vi.hoisted(() => ({
  loadProjects: vi.fn(),
  saveProjects: vi.fn(),
  loadAudio: vi.fn(),
  deleteAudio: vi.fn(),
  getWaveform: vi.fn(),
  saveRecovery: vi.fn(),
  loadRecovery: vi.fn(),
  deleteRecovery: vi.fn(),
}));
import { Page, estimateVoiceoverSeconds } from "./voiceover";
import { VOICEOVER_PRONUNCIATION_DICTIONARY_KEY } from "@/lib/voiceover-pronunciation";
import { splitVoiceoverText } from "@/lib/voiceover-chunking";

vi.mock("sonner", () => ({ toast: toastMocks }));

vi.mock("@/lib/voiceover-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/voiceover-storage")>();
  return {
    ...actual,
    loadVoiceoverProjects: voiceoverStorageMocks.loadProjects,
    saveVoiceoverProjects: voiceoverStorageMocks.saveProjects,
    loadVoiceoverAudio: voiceoverStorageMocks.loadAudio,
    deleteVoiceoverAudio: voiceoverStorageMocks.deleteAudio,
    saveVoiceoverRecovery: voiceoverStorageMocks.saveRecovery,
    loadVoiceoverRecovery: voiceoverStorageMocks.loadRecovery,
    deleteVoiceoverRecovery: voiceoverStorageMocks.deleteRecovery,
  };
});

vi.mock("@/lib/voiceover-audio-editor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/voiceover-audio-editor")>();
  return {
    ...actual,
    getVoiceoverWaveform: voiceoverStorageMocks.getWaveform,
  };
});


vi.mock("@/components/app/ui", () => ({
  PageHeader: ({ title, desc }: { title: string; desc: string }) => (
    <header><h1>{title}</h1><p>{desc}</p></header>
  ),
  seo: () => ({}),
  useUiLanguage: () => "en",
  NeonLoading: () => null,
}));


const recoveryData = new Map<string, Array<Blob | null>>();

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("Voice Over Studio", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    toastMocks.info.mockClear();
    voiceoverStorageMocks.loadProjects.mockReset().mockResolvedValue([]);
    voiceoverStorageMocks.saveProjects.mockReset().mockResolvedValue(undefined);
    voiceoverStorageMocks.loadAudio.mockReset().mockResolvedValue(null);
    voiceoverStorageMocks.deleteAudio.mockReset().mockResolvedValue(undefined);
    voiceoverStorageMocks.getWaveform.mockReset().mockResolvedValue([0.4, 0.6, 0.8]);
    recoveryData.clear();
    voiceoverStorageMocks.saveRecovery.mockReset().mockImplementation(async (signature: string, chunks: Array<Blob | null>) => {
      recoveryData.set(signature, chunks);
    });
    voiceoverStorageMocks.loadRecovery.mockReset().mockImplementation(async (signature: string) => recoveryData.get(signature) ?? null);
    voiceoverStorageMocks.deleteRecovery.mockReset().mockImplementation(async (signature: string) => {
      recoveryData.delete(signature);
    });
    window.localStorage.clear();
  });

  it("runs in-app diagnostics and labels missing optional checks as skipped, not errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      checks: [{ id: "gemini-key", status: "pass", message: "GEMINI_API_KEY is configured." }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(window, "AudioContext", { configurable: true, value: vi.fn() });
    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: /Scan for Errors/i }));

    await screen.findByText(/0 confirmed error\(s\)/i);
    expect(screen.getByText(/GEMINI KEY · PASS/i)).toBeInTheDocument();
    expect(screen.getByText(/GEMINI LIVE · SKIPPED/i)).toBeInTheDocument();
    expect(screen.getByText(/No script is loaded/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/voiceover", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ action: "diagnostics" }),
    }));
  });

  it("reports a real diagnostic API failure as an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })));
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: /Scan for Errors/i }));
    await screen.findByText(/1 confirmed error\(s\)/i);
    expect(screen.getByText(/API ROUTE · FAIL/i)).toBeInTheDocument();
  });

  it("runs the Master Script QA Bot only when requested and shows evidence-backed findings", async () => {
    const source = "This is a sufficiently long script for the Master QA Bot to inspect. The story continues with a clear gameplay explanation.";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      findings: [{
        category: "naturalness",
        severity: "warning",
        evidence: "clear gameplay explanation",
        explanation: "This phrase may sound generic when spoken.",
        recommendation: "Add a specific detail from the actual gameplay.",
      }],
      overall: "needs_review",
      summary: "One item needs review.",
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: source } });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Review Script/i }));
    await screen.findByText(/Result\s*·\s*NEEDS REVIEW/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "review-script",
      language: "en",
      text: source,
    });
    expect(screen.getAllByText(/clear gameplay explanation/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: source + " Added sentence." } });
    expect(screen.getByText(/script changed/i)).toBeInTheDocument();
  });

  it("runs deterministic local script preflight without making an AI request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "ဒီနေ့ gameplay မှာ team fight ကို control လုပ်ပြီး objective ယူသွားမယ်။" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run preflight/i }));
    expect(await screen.findByText(/Local script preflight/i)).toBeInTheDocument();
    expect(screen.getByText(/English words/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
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

  it("applies reusable pronunciation rules to TTS while preserving the visible source script", async () => {
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:pronunciation-dictionary-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    const sourceScript = "Shangguan and Xiao Qiao use Skill 1.";
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: sourceScript },
    });
    fireEvent.change(screen.getByLabelText(/Reusable pronunciation dictionary/i), {
      target: { value: "Shangguan => ရှန်ကွမ်\nXiao Qiao => ရှောင်ချောင်" },
    });

    await waitFor(() => {
      expect(window.localStorage.getItem(VOICEOVER_PRONUNCIATION_DICTIONARY_KEY))
        .toContain("Shangguan => ရှန်ကွမ်");
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(request.text).toBe("ရှန်ကွမ် and ရှောင်ချောင် use Skill 1.");
    expect(screen.getByLabelText(/Voice-over script/i)).toHaveValue(sourceScript);
    expect(toastMocks.error).not.toHaveBeenCalled();
  });

  it("blocks TTS when a pronunciation dictionary line is malformed", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Shangguan uses Skill 1." },
    });
    fireEvent.change(screen.getByLabelText(/Reusable pronunciation dictionary/i), {
      target: { value: "Shangguan has no spoken form" },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(/use "original => spoken form"/i);
    fireEvent.click(screen.getByRole("button", { name: /Generate voice-over/i }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("previews the first five pronunciation dictionary entries with the selected voice", async () => {
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:pronunciation-preview-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Reusable pronunciation dictionary/i), {
      target: { value: "Shangguan => ရှန်ကွမ်\nXiao Qiao => ရှောင်ချောင်" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Preview pronunciation rules/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(request).toMatchObject({
      action: "speak",
      text: "ရှန်ကွမ်. ရှောင်ချောင်",
    });
    expect(toastMocks.success).toHaveBeenCalledWith(expect.stringContaining("one TTS request"));
    expect(toastMocks.error).not.toHaveBeenCalled();
  });

  it("checks every retained TTS segment for full-length pronunciation QA", async () => {
    const script = Array.from({ length: 18 }, (_, index) =>
      `Part ${index + 1}: Today we will explain important gameplay decisions, map awareness, positioning, team coordination, and timing.`,
    ).join(" ");
    const chunks = splitVoiceoverText(script, "en", 45, 60);
    expect(chunks.length).toBeGreaterThan(1);
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const ttsResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    const qaResponse = { transcript: "Today we will explain gameplay decisions.", findings: [], overall: "ready", summary: "No clear mismatch in this segment." };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-full-qa-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn();
    for (let index = 0; index < chunks.length; index += 1) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(ttsResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    }
    for (let index = 0; index < chunks.length; index += 1) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(qaResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    }
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: script } });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(chunks.length), { timeout: 10_000 });
    expect(await screen.findByText(/Your audio is ready/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Transcribe & compare/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(chunks.length * 2), { timeout: 10_000 });

    const qaCalls = fetchMock.mock.calls.slice(chunks.length);
    expect(qaCalls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).text))
      .toEqual(chunks.map((chunk) => chunk.text));
    expect(qaCalls.every((call) => JSON.parse(String((call[1] as RequestInit).body)).action === "pronunciation-qa")).toBe(true);
    expect(await screen.findByText(new RegExp(`Checked ${chunks.length} audio segment\\(s\\)`))).toBeInTheDocument();
    expect(toastMocks.error).not.toHaveBeenCalled();
  }, 20_000);

  it("resumes full-length pronunciation QA from the first unchecked segment after quota failure", async () => {
    const script = Array.from({ length: 18 }, (_, index) =>
      `Part ${index + 1}: Today we will explain important gameplay decisions, map awareness, positioning, team coordination, and timing.`,
    ).join(" ");
    const chunks = splitVoiceoverText(script, "en", 45, 60);
    expect(chunks.length).toBeGreaterThan(1);
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const ttsResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    const qaResponse = { transcript: "Today we will explain gameplay decisions.", findings: [], overall: "ready", summary: "Segment reviewed." };
    const quotaResponse = { error: "Gemini Free Tier Quota exceeded" };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-qa-resume-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn();
    for (let index = 0; index < chunks.length; index += 1) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(ttsResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    }
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(qaResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(quotaResponse), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    }));
    for (let index = 0; index < chunks.length - 1; index += 1) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(qaResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    }
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: script } });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(chunks.length), { timeout: 10_000 });
    expect(await screen.findByText(/Your audio is ready/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Transcribe & compare/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(chunks.length + 2), { timeout: 10_000 });
    expect(await screen.findByText(new RegExp(`Completed 1 of ${chunks.length} pronunciation QA segments`))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Resume QA/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(chunks.length * 2 + 1), { timeout: 10_000 });

    const qaCalls = fetchMock.mock.calls.slice(chunks.length);
    const qaTexts = qaCalls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).text);
    expect(qaTexts.filter((text) => text === chunks[0].text)).toHaveLength(1);
    expect(qaTexts.filter((text) => text === chunks[1].text)).toHaveLength(2);
    expect(await screen.findByText(new RegExp(`Checked ${chunks.length} audio segment\\(s\\)`))).toBeInTheDocument();
  }, 20_000);

  it("sends the selected style with custom delivery direction and consumes WAV bytes", async () => {
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: "Hello gaming world" },
    });
    fireEvent.change(screen.getByLabelText(/Custom delivery direction/i), {
      target: { value: "Speak clearly and confidently at a fast pace." },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      action: "speak",
      text: "Hello gaming world",
      style: "energetic gaming narrator; Speak clearly and confidently at a fast pace.",
    });
    await waitFor(() => expect(toastMocks.success.mock.calls.length + toastMocks.error.mock.calls.length).toBeGreaterThan(0));
    expect(toastMocks.error.mock.calls).toEqual([]);
    expect(toastMocks.success).toHaveBeenCalled();
    expect(await screen.findByText(/Your audio is ready/i)).toBeInTheDocument();
  });


  it("keeps the Friendly creator label out of spoken text and sends its style separately", async () => {
    const script = "The exact words that the creator wants the narrator to speak.";
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audioWavBase64 } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:friendly-creator-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Voice-over script/i), { target: { value: script } });
    fireEvent.change(screen.getByLabelText(/Speaking style/i), {
      target: { value: "friendly conversational creator" },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const request = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(request).toMatchObject({
      action: "speak",
      text: script,
      style: "friendly conversational creator",
    });
    expect(request.text).not.toContain("Friendly creator");
    expect(request.text).not.toContain("friendly conversational creator");
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalled());
    expect(toastMocks.error).not.toHaveBeenCalled();
  });

  it("shows the server request ID when voice generation fails", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({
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
    }, { timeout: 8_000 });
  }, 10_000);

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
  it.each([
    ["my", "ဒီနေ့ Gameplay မှာ အရေးကြီးတဲ့ ဆုံးဖြတ်ချက်တွေကို တစ်ဆင့်ချင်း ရှင်းပြသွားပါမယ်။ "],
    ["en", "Today we will explain the important gameplay decisions, map awareness, positioning, and timing in a clear and practical way. "],
    ["mixed", "ဒီနေ့ Gameplay မှာ map awareness နဲ့ positioning ကို သေချာကြည့်ပြီး အချိန်ကိုက်ဆုံးဖြတ်ချက်ချသွားပါမယ်။ "],
  ] as const)("generates a long %s script through multiple WAV API chunks", async (language, sentence) => {
    const validWav = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-chunk-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(geminiResponse), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: language === "my" ? "မြန်မာ" : language === "en" ? "English" : "မြန်မာ + English" }));
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: sentence.repeat(45) },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1), { timeout: 5_000 });
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalled(), { timeout: 15_000 });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    for (const [, request] of fetchMock.mock.calls) {
      const body = JSON.parse(String((request as RequestInit).body));
      expect(body.action).toBe("speak");
      expect(body.language).toBe(language);
      expect(body.text.length).toBeLessThanOrEqual(4_000);
    }
    expect(await screen.findByText(/Your audio is ready/i)).toBeInTheDocument();
  }, 20_000);

  it("preserves successful WAV segments after a quota failure and resumes only missing segments", async () => {
    const validWav = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-resume-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Gemini quota exceeded" }), { status: 429, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(geminiResponse), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    const script = Array.from({ length: 18 }, (_, index) => `Part ${index + 1}: Today we will explain important gameplay decisions, map awareness, positioning, team coordination, and timing.`).join(" ");
    fireEvent.change(screen.getByLabelText(/Voice-over script/i), {
      target: { value: script },
    });
    const generateButton = screen.getByRole("button", { name: /Generate voice-over/i });
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Partial audio preserved/i);
    await waitFor(() => expect(generateButton).not.toBeDisabled());
    fireEvent.click(generateButton);

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalled(), { timeout: 10_000 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const firstRequest = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    const failedRequest = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    const resumedRequest = JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body));
    expect(firstRequest.text).not.toBe(failedRequest.text);
    expect(resumedRequest.text).toBe(failedRequest.text);
    const finalRequest = JSON.parse(String((fetchMock.mock.calls[3][1] as RequestInit).body));
    expect(finalRequest.text).not.toBe(failedRequest.text);
  }, 15_000);


  it("does not let a late Project A audio load replace Project B audio", async () => {
    const projectA = {
      id: "project-a", title: "Project A", prompt: "", script: "Project A script",
      language: "en", voice: "Kore", style: "energetic gaming narrator",
      scriptLength: "standard", updatedAt: 1,
    };
    const projectB = {
      id: "project-b", title: "Project B", prompt: "", script: "Project B script",
      language: "en", voice: "Puck", style: "calm and clear storyteller",
      scriptLength: "standard", updatedAt: 2,
    };
    voiceoverStorageMocks.loadProjects.mockResolvedValue([projectA, projectB]);
    const pendingA = deferred<Blob | null>();
    const blobA = new Blob(["audio-a"], { type: "audio/wav" });
    const blobB = new Blob(["audio-b"], { type: "audio/wav" });
    voiceoverStorageMocks.loadAudio.mockImplementation((id: string) =>
      id === "project-a" ? pendingA.promise : Promise.resolve(blobB),
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => blob === blobA ? "blob:project-a" : "blob:project-b"),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    render(<Page />);

    await screen.findByText("Project A");
    fireEvent.click(screen.getByText("Project A"));
    fireEvent.click(screen.getByText("Project B"));
    await screen.findByRole("img", { name: /Audio waveform preview/i });
    expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:project-b");

    pendingA.resolve(blobA);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:project-b");
    expect(toastMocks.success.mock.calls.filter(([message]) =>
      String(message).includes("Project and saved audio recovered"),
    )).toHaveLength(1);
  });

  it("does not let a late Project A waveform overwrite Project B waveform", async () => {
    const projectA = {
      id: "project-a", title: "Project A", prompt: "", script: "Project A script",
      language: "en", voice: "Kore", style: "energetic gaming narrator",
      scriptLength: "standard", updatedAt: 1,
    };
    const projectB = {
      id: "project-b", title: "Project B", prompt: "", script: "Project B script",
      language: "en", voice: "Puck", style: "calm and clear storyteller",
      scriptLength: "standard", updatedAt: 2,
    };
    voiceoverStorageMocks.loadProjects.mockResolvedValue([projectA, projectB]);
    const blobA = new Blob(["audio-a"], { type: "audio/wav" });
    const blobB = new Blob(["audio-b"], { type: "audio/wav" });
    const pendingWaveformA = deferred<number[]>();
    voiceoverStorageMocks.loadAudio.mockImplementation((id: string) =>
      Promise.resolve(id === "project-a" ? blobA : blobB),
    );
    voiceoverStorageMocks.getWaveform.mockImplementation((blob: Blob) =>
      blob === blobA ? pendingWaveformA.promise : Promise.resolve([0.8, 0.6]),
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => blob === blobA ? "blob:project-a" : "blob:project-b"),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    render(<Page />);

    await screen.findByText("Project A");
    fireEvent.click(screen.getByText("Project A"));
    await waitFor(() => expect(voiceoverStorageMocks.getWaveform).toHaveBeenCalledWith(blobA));
    fireEvent.click(screen.getByText("Project B"));
    const waveform = await screen.findByRole("img", { name: /Audio waveform preview/i });
    await waitFor(() => expect(waveform.querySelector("span")?.getAttribute("style")).toContain("80%"));

    pendingWaveformA.resolve([0.2, 0.1]);
    await Promise.resolve();
    await waitFor(() => expect(waveform.querySelector("span")?.getAttribute("style")).toContain("80%"));
    expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:project-b");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("removes invalid saved WAV audio instead of restoring an unusable audio URL", async () => {
    const project = {
      id: "invalid-project", title: "Invalid Audio Project", prompt: "", script: "Project script",
      language: "en", voice: "Kore", style: "energetic gaming narrator",
      scriptLength: "standard", updatedAt: 1,
    };
    voiceoverStorageMocks.loadProjects.mockResolvedValue([project]);
    voiceoverStorageMocks.loadAudio.mockResolvedValue(new Blob(["not a wav file"], { type: "audio/wav" }));
    voiceoverStorageMocks.getWaveform.mockRejectedValue(new Error("Invalid WAV header"));
    const createObjectUrl = vi.fn(() => "blob:invalid-audio");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
    render(<Page />);

    await screen.findByText("Invalid Audio Project");
    fireEvent.click(screen.getByText("Invalid Audio Project"));

    await waitFor(() => expect(voiceoverStorageMocks.deleteAudio).toHaveBeenCalledWith("invalid-project"));
    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(document.querySelector("audio")).toBeNull();
    expect(toastMocks.info).toHaveBeenCalledWith(
      expect.stringContaining("invalid saved audio was removed"),
    );
  });


  it("pauses Project A playback and revokes its URL when switching to Project B", async () => {
    const projectA = {
      id: "project-a", title: "Project A", prompt: "", script: "Project A script",
      language: "en", voice: "Kore", style: "energetic gaming narrator",
      scriptLength: "standard", updatedAt: 1,
    };
    const projectB = {
      id: "project-b", title: "Project B", prompt: "", script: "Project B script",
      language: "en", voice: "Puck", style: "calm and clear storyteller",
      scriptLength: "standard", updatedAt: 2,
    };
    voiceoverStorageMocks.loadProjects.mockResolvedValue([projectA, projectB]);
    const blobA = new Blob(["audio-a"], { type: "audio/wav" });
    const blobB = new Blob(["audio-b"], { type: "audio/wav" });
    voiceoverStorageMocks.loadAudio.mockImplementation((id: string) =>
      Promise.resolve(id === "project-a" ? blobA : blobB),
    );
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => blob === blobA ? "blob:project-a" : "blob:project-b"),
    });
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
    const pauseAudio = vi.spyOn(HTMLMediaElement.prototype, "pause");
    render(<Page />);

    await screen.findByText("Project A");
    fireEvent.click(screen.getByText("Project A"));
    await waitFor(() => expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:project-a"));
    const audio = document.querySelector("audio");
    expect(audio).not.toBeNull();
    Object.defineProperty(audio, "paused", { configurable: true, value: false });
    fireEvent.play(audio as HTMLAudioElement);

    fireEvent.click(screen.getByText("Project B"));
    await waitFor(() => expect(document.querySelector("audio")?.getAttribute("src")).toBe("blob:project-b"));
    expect(pauseAudio).toHaveBeenCalled();
    await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledWith("blob:project-a"));
  });

  it("formats four script sections locally and reads script aloud via browser SpeechSynthesis without AI calls or duplicate keys", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: () => [
          { name: "Bosnian Bosnia & Herzegovina", lang: "bs-BA", voiceURI: "bs-1" },
          { name: "Bosnian Bosnia & Herzegovina", lang: "bs-BA", voiceURI: "bs-2" },
          { name: "Hindi India", lang: "hi-IN", voiceURI: "hi-1" },
          { name: "Hindi India", lang: "hi-IN", voiceURI: "hi-2" },
          { name: "Chinese Hong Kong", lang: "zh-HK", voiceURI: "zh-1" },
          { name: "Chinese Hong Kong", lang: "yue-HK", voiceURI: "zh-2" },
        ],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        text: string;
        rate = 1;
        voice: unknown = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    });

    render(<Page />);
    const editor = screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement;
    fireEvent.change(editor, {
      target: {
        value: "Sentence one opens the hook. Sentence two sets up the match. Sentence three hits the climax. Sentence four wraps up the lesson.",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Format 4 sections locally \(No AI\)/i }));
    await waitFor(() => expect(editor.value.split(/\n\n/)).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: /Read script aloud \(No AI\)/i }));
    expect(cancelMock).toHaveBeenCalled();
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("loads a 4-beat Recap template, syncs beat card edits, and sends project to Subtitle Studio without AI", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const assignMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign: assignMock },
    });

    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: /Movie Recap 4 Beats/i }));
    const mainScript = screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement;
    expect(mainScript.value.split(/\n\n/)).toHaveLength(4);

    const hookBox = screen.getByLabelText(/01 · Hook/i) as HTMLTextAreaElement;
    fireEvent.change(hookBox, { target: { value: "Custom recap hook line." } });
    expect(mainScript.value).toContain("Custom recap hook line.");

    fireEvent.click(screen.getByRole("button", { name: /Movie Recap · Calm & Deep/i }));
    expect((screen.getByLabelText(/Speaking style/i) as HTMLSelectElement).value).toBe("cinematic storytelling narrator");

    const sendButton = screen.getAllByRole("button", { name: /Send to Subtitle Studio/i })[0];
    expect(sendButton).toBeDefined();
    if (sendButton) fireEvent.click(sendButton);
    await waitFor(() => expect(assignMock).toHaveBeenCalledWith("/subtitle-studio"));
    expect(window.localStorage.getItem("bgc-recap-handoff-project-id")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

});
