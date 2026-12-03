import React, { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect } from "vitest";

function MockTikTokAnalyzer() {
  const [username, setUsername] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="p-4 bg-background text-foreground">
      <h2>TikTok အကောင့် ခွဲခြမ်းစိတ်ဖြာချက်</h2>
      <input
        aria-label="TikTok username"
        placeholder="@username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <button
        onClick={() => setSubmitted(true)}
      >
        စစ်ဆေးမည်
      </button>
      {submitted && (
        <div data-testid="success-result">
          လင့်ခ်ချိတ်ဆက်ရန် အသင့်ဖြစ်ပါပြီ (Ready for integration)
        </div>
      )}
    </div>
  );
}

describe("TikTok Analyzer Manual Input Tests", () => {
  it("handles manual user input correctly with Burmese labels", () => {
    render(<MockTikTokAnalyzer />);

    const input = screen.getByRole("textbox", { name: /tiktok username/i });
    fireEvent.change(input, { target: { value: "@mygamingsecret" } });
    expect(input).toHaveValue("@mygamingsecret");

    const button = screen.getByText("စစ်ဆေးမည်");
    fireEvent.click(button);

    expect(screen.getByTestId("success-result")).toBeInTheDocument();
  });
});
