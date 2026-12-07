import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
import { Page, estimateVoiceoverSeconds } from "./voiceover";

vi.mock("sonner", () => ({ toast: toastMocks }));

vi.mock("@/components/app/ui", () => ({
  PageHeader: ({ title, desc }: { title: string; desc: string }) => (
    <header><h1>{title}</h1><p>{desc}</p></header>
  ),
  seo: () => ({}),
  useUiLanguage: () => "en",
  NeonLoading: () => null,
}));

describe("Voice Over Studio", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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

  it("generates five fresh Hero-specific prompts and sends the selected brief", async () => {
    const generatedScript = "A complete Honor of Kings hero narration with practical teaching points.";
    const generatedFocus = "Teach this exact hero through practical skill decision-making, matchup awareness, and a distinct coaching narrative. Avoid unsupported details and do not reuse generic filler.";
    const heroTemplates = [
      { id: "hero-prompt-1", title: "Hero Overview", titleMy: "Hero အနှစ်ချုပ်", description: "Role and match flow", descriptionMy: "Role နဲ့ ပွဲစဉ်ကစားပုံ", focus: generatedFocus },
      { id: "hero-prompt-2", title: "Skill & Combo Mastery", titleMy: "Skill နဲ့ Combo", description: "Timing and execution", descriptionMy: "အချိန်ကိုက် အသုံးချနည်း", focus: generatedFocus },
      { id: "hero-prompt-3", title: "Ranked Match Plan", titleMy: "Ranked ပွဲအစီအစဉ်", description: "Early to late game", descriptionMy: "ပွဲအစမှ အဆုံးထိ", focus: generatedFocus },
      { id: "hero-prompt-4", title: "Positioning Mistakes", titleMy: "Positioning အမှားများ", description: "Threats and corrections", descriptionMy: "အန္တရာယ်နဲ့ ပြင်ဆင်နည်း", focus: generatedFocus },
      { id: "hero-prompt-5", title: "Matchups & Team Synergy", titleMy: "Matchup နဲ့ Team Synergy", description: "Draft and coordination", descriptionMy: "အသင်းဖွဲ့စည်းပုံနဲ့ ပူးပေါင်းမှု", focus: generatedFocus },
    ];
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { action: string };
      const response = body.action === "hero-prompts" ? { templates: heroTemplates } : { script: generatedScript };
      return Promise.resolve(new Response(JSON.stringify(response), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    fireEvent.change(screen.getByLabelText(/Search or enter a Hero/i), {
      target: { value: "Xiao Qiao" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate five hero-specific prompts/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      action: "hero-prompts",
      heroName: "Xiao Qiao",
      language: "en",
    });

    const template = await screen.findByRole("button", { name: /Skill & Combo Mastery/i });
    fireEvent.click(template);

    expect(template).toHaveAttribute("aria-pressed", "true");
    const prompt = (screen.getByLabelText(/Video prompt/i) as HTMLTextAreaElement).value;
    expect(prompt).toContain("Hero: Xiao Qiao");
    expect(prompt).toContain("Skill & Combo Mastery");
    expect(prompt).toContain(generatedFocus);
    expect(prompt.length).toBeLessThanOrEqual(1200);
    expect((screen.getByLabelText(/Script length/i) as HTMLSelectElement).value).toBe("five-minute");

    fireEvent.click(screen.getByRole("button", { name: /Generate script from prompt/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const request = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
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

  it("sends the selected style with custom delivery direction and consumes WAV bytes", async () => {
    const audioWavBase64 = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";
    const geminiResponse = { steps: [{ type: "model_output", content: [{ type: "audio", data: audioWavBase64 }] }] };
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voiceover-test") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(geminiResponse), {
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
