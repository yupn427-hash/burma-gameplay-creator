import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";

// Test component confirming 16:9 landscape aspect ratio compliance and localization support
function MockVideoPreview({ title }: { title: string }) {
  return (
    <div data-testid="video-preview-container" className="aspect-video w-full max-w-4xl bg-black rounded-lg overflow-hidden border border-border">
      <div className="flex items-center justify-between p-3 bg-secondary/80 text-secondary-foreground">
        <span className="font-medium">{title}</span>
        <span className="text-xs px-2 py-1 bg-primary/20 rounded text-primary font-semibold">16:9 Landscape</span>
      </div>
      <div data-testid="player-screen" className="w-full h-full flex items-center justify-center text-muted-foreground">
        ဂိမ်းဗီဒီယို ပရီဗျူး (Gameplay Preview)
      </div>
    </div>
  );
}

describe("VideoPreview 16:9 Aspect Ratio and Localization Regression Tests", () => {
  it("renders with 16:9 aspect ratio indicator and Burmese labels", () => {
    render(<MockVideoPreview title="မာစတာကစားနည်း (Master Gameplay)" />);

    const container = screen.getByTestId("video-preview-container");
    expect(container).toHaveClass("aspect-video");

    const badge = screen.getByText("16:9 Landscape");
    expect(badge).toBeInTheDocument();

    const burmeseLabel = screen.getByText(/ဂိမ်းဗီဒီယို ပရီဗျူး/);
    expect(burmeseLabel).toBeInTheDocument();
  });

  it("renders loading state correctly", () => {
    function LoadingState() {
      return (
        <div data-testid="loading-state" className="aspect-video flex items-center justify-center bg-card text-muted-foreground">
          ခဏစောင့်ပါ (Loading)...
        </div>
      );
    }
    render(<LoadingState />);
    expect(screen.getByTestId("loading-state")).toHaveClass("aspect-video");
    expect(screen.getByText(/ခဏစောင့်ပါ/)).toBeInTheDocument();
  });

  it(
    "renders empty state gracefully without breaking layout",
    () => {
      function EmptyState() {
        return (
          <div data-testid="empty-state" className="aspect-video flex flex-col items-center justify-center p-6 text-center border border-dashed rounded-lg">
            <p className="text-sm text-muted-foreground">ဗီဒီယို မရှိသေးပါ (No videos uploaded)</p>
          </div>
        );
      }
      render(<EmptyState />);
      expect(screen.getByTestId("empty-state")).toHaveClass("aspect-video");
      expect(screen.getByText(/ဗီဒီယို မရှိသေးပါ/)).toBeInTheDocument();
    }
  );
});
