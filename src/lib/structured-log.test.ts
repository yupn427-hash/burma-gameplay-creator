import { describe, expect, it, vi } from "vitest";
import { logError, logInfo } from "./structured-log";

describe("structured-log", () => {
  it("emits single-line JSON with level, event and error fields", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("test.failure", new Error("boom"), { status: 500, skip: undefined });
    const line = spy.mock.calls[0]?.[0] as string;
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.level).toBe("error");
    expect(parsed.event).toBe("test.failure");
    expect(parsed.errorName).toBe("Error");
    expect(parsed.errorMessage).toBe("boom");
    expect(parsed.status).toBe(500);
    expect("skip" in parsed).toBe(false);
    spy.mockRestore();
  });

  it("logs info without error fields", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logInfo("test.ok", { count: 3 });
    const parsed = JSON.parse(spy.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.count).toBe(3);
    spy.mockRestore();
  });
});
