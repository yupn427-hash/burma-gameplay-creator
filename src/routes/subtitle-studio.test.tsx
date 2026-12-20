import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const extractorMocks = vi.hoisted(() => ({
  extractChunkedVideoAudio: vi.fn(),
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

vi.mock("@/components/app/local-video-editor", () => ({
  LocalVideoEditor: () => <div data-testid="local-video-editor" />,
}));

vi.mock("@/lib/voiceover-storage", () => ({
  loadVoiceoverProjects: vi.fn().mockResolvedValue([]),
  loadVoiceoverAudio: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/subtitle-audio-extractor", async () => {
  const actual = await vi.importActual<typeof import("@/lib/subtitle-audio-extractor")>("@/lib/subtitle-audio-extractor");
  return {
    ...actual,
    extractChunkedVideoAudio: extractorMocks.extractChunkedVideoAudio,
  };
});

import { Route } from "./subtitle-studio";

const Page = Route.options.component!;

describe("Subtitle Studio workflow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    toastMocks.success.mockClear();
    toastMocks.error.mockClear();
    toastMocks.info.mockClear();
    extractorMocks.extractChunkedVideoAudio.mockReset();
    window.localStorage.clear();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => "blob:mock-video");
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-video");
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    }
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

  it("automatically extracts 10-minute chunked audio on upload, transcribes into chosen language, and lets users adjust old subtitle cover", async () => {
    extractorMocks.extractChunkedVideoAudio.mockResolvedValue({
      durationSeconds: 600,
      chunks: [
        {
          index: 0,
          total: 2,
          startSec: 0,
          endSec: 150,
          durationSec: 150,
          blob: new Blob([new Uint8Array(1024)], { type: "audio/wav" }),
        },
        {
          index: 1,
          total: 2,
          startSec: 150,
          endSec: 300,
          durationSec: 150,
          blob: new Blob([new Uint8Array(1024)], { type: "audio/wav" }),
        },
      ],
    });

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            segments: [{ start: 2, end: 5, text: "ပထမပိုင်း မြန်မာစာတန်း" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            segments: [{ start: 154, end: 158, text: "ဒုတိယပိုင်း မြန်မာစာတန်း" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<Page />);

    const videoInput = screen.getByLabelText(/Upload video file/i);
    const mockFile = new File([new Uint8Array(4096)], "10min-gameplay.mp4", { type: "video/mp4" });
    fireEvent.change(videoInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(extractorMocks.extractChunkedVideoAudio).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.getByDisplayValue("ပထမပိုင်း မြန်မာစာတန်း")).toBeInTheDocument();
      expect(screen.getByDisplayValue("ဒုတိယပိုင်း မြန်မာစာတန်း")).toBeInTheDocument();
    });

    // Verify cover overlay for erasing/covering old burned-in subtitles adjusts height & offset
    const cover = screen.getByTestId("old-subtitle-cover");
    expect(cover.style.height).toBe("18%");
    fireEvent.change(screen.getByLabelText(/Old subtitle cover height/i), { target: { value: "26" } });
    fireEvent.change(screen.getByLabelText(/Cover bottom offset/i), { target: { value: "6" } });
    expect(cover.style.height).toBe("26%");
    expect(cover.style.bottom).toBe("6%");
  });
});
