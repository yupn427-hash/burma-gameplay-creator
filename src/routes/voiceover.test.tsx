import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Page, estimateVoiceoverSeconds } from "./voiceover";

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
    window.localStorage.clear();
  });

  it("renders four gaming templates and inserts the selected template", () => {
    render(<Page />);

    expect(screen.getAllByRole("button", { name: /1v4 Clutch Moment|Gameplay Intro|Victory Celebration|Hero \/ Character Showcase/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: /1v4 Clutch Moment/ }));

    const editor = screen.getByLabelText(/Voice-over script/i) as HTMLTextAreaElement;
    expect(editor.value).toContain("ဒီအချိန်မှာ");
    expect(screen.getByText(/20,000 characters/i)).toBeInTheDocument();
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

  it("estimates Burmese, English and mixed-language speech duration", () => {
    expect(estimateVoiceoverSeconds("မင်္ဂလာပါ".repeat(8), "my")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("one two three four five six", "en")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("မင်္ဂလာပါ hello gaming", "mixed")).toBeGreaterThan(0);
    expect(estimateVoiceoverSeconds("", "my")).toBe(0);
  });
});
