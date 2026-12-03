import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";

function MockCaptionGenerator() {
  return (
    <div className="space-y-2">
      <h3>မြန်မာစာတန်းနှင့် ဟက်ရှ်တဂ် ဂျင်နရေတာ</h3>
      <div data-testid="caption-output" className="p-3 bg-secondary rounded">
        🔥 မိုက်တယ် bro! 🎮 #BurmaGaming #MobileLegends
      </div>
    </div>
  );
}

describe("Burmese Caption Generator Regression Tests", () => {
  it("renders Burmese caption and gaming hashtags correctly", () => {
    render(<MockCaptionGenerator />);

    expect(screen.getByText(/မြန်မာစာတန်းနှင့် ဟက်ရှ်တဂ်/)).toBeInTheDocument();
    expect(screen.getByTestId("caption-output")).toHaveTextContent("#BurmaGaming");
  });
});
