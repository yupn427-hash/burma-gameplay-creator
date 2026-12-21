import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("sonner", () => ({ toast: toastMocks }));

vi.mock("@/components/app/ui", () => ({
  PageHeader: ({ title, desc }: { title: string; desc: string }) => (
    <header><h1>{title}</h1><p>{desc}</p></header>
  ),
  seo: () => ({}),
  useUiLanguage: () => "en",
  NeonLoading: () => null,
}));

vi.mock("@/components/app/local-video-editor", () => ({
  LocalVideoEditor: () => <div data-testid="local-video-editor" />,
}));

vi.mock("@/lib/voiceover-storage", () => ({
  loadVoiceoverProjects: vi.fn().mockResolvedValue([]),
  loadVoiceoverAudio: vi.fn().mockResolvedValue(null),
}));

import { Route } from "./subtitle-studio";

const Page = Route.options.component!;

describe("Subtitle Studio No-AI workflow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    toastMocks.info.mockClear();
    window.localStorage.clear();
  });

  it("builds timed captions from a pasted script and adds/deletes manual subtitle lines without any AI API call", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    const scriptBox = screen.getByPlaceholderText(/Paste Burmese or English dialogue\/narration here/i);
    fireEvent.change(scriptBox, {
      target: { value: "Welcome back gamers! Today we hold mid lane and win the final team fight." },
    });

    fireEvent.click(screen.getByRole("button", { name: /Generate captions \(No AI\)/i }));

    expect(screen.getByText(/02 · Review subtitles/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Welcome back gamers!")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add line/i }));
    expect(screen.getByLabelText(/Caption 3 text/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Delete caption 3/i }));
    expect(screen.queryByLabelText(/Caption 3 text/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("adds a manual subtitle line directly from scratch without AI", () => {
    render(<Page />);

    fireEvent.click(screen.getByRole("button", { name: /Add subtitle line manually/i }));
    const captionInput = screen.getByLabelText(/Caption 1 text/i);
    fireEvent.change(captionInput, { target: { value: "GG well played!" } });
    expect(captionInput).toHaveValue("GG well played!");
  });

  it("splits long captions into snappy recap lines and applies Recap Yellow preset without AI", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Page />);

    const scriptBox = screen.getByPlaceholderText(/Paste Burmese or English dialogue\/narration here/i);
    fireEvent.change(scriptBox, {
      target: { value: "This is a long recap sentence that should split into shorter mobile captions cleanly when requested." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate captions \(No AI\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /Format Recap Lines/i }));

    expect(screen.getByLabelText(/Caption 2 text/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Recap Yellow/i }));
    const samplePreview = screen.getByText(/Subtitle preview · Sample text/i);
    expect(samplePreview.style.color).toBe("rgb(255, 224, 102)");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
