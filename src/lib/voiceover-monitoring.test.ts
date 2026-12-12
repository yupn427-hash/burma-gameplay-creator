import { describe, expect, it } from "vitest";
import {
  appendVoiceoverMonitorEvent,
  classifyVoiceoverError,
  parseVoiceoverMonitoring,
  summarizeVoiceoverMonitoring,
  type VoiceoverGenerationEvent,
} from "./voiceover-monitoring";

const event = (id: string, outcome: VoiceoverGenerationEvent["outcome"], durationMs: number): VoiceoverGenerationEvent => ({
  id,
  createdAt: Number(id),
  outcome,
  language: "my",
  voice: "Kore",
  chunkCount: 3,
  durationMs,
});

describe("Voice Over local generation monitoring", () => {
  it("summarizes success, failure, cancellation and average successful duration", () => {
    const summary = summarizeVoiceoverMonitoring([
      event("3", "success", 10_000),
      event("2", "failure", 4_000),
      event("1", "cancelled", 2_000),
      event("4", "success", 20_000),
    ]);
    expect(summary).toMatchObject({
      total: 4,
      success: 2,
      failure: 1,
      cancelled: 1,
      successRate: 50,
      averageSuccessDurationMs: 15_000,
      lastFailureAt: 2,
    });
  });

  it("classifies common Gemini generation failures without storing request contents", () => {
    expect(classifyVoiceoverError("Gemini quota exceeded HTTP 429")).toBe("quota");
    expect(classifyVoiceoverError("Network connection failed")).toBe("network");
    expect(classifyVoiceoverError("Request timed out")).toBe("timeout");
    expect(classifyVoiceoverError("HTTP 503 server unavailable")).toBe("server");
  });

  it("keeps only the newest fifty events", () => {
    const events = Array.from({ length: 55 }, (_, index) => event(String(index + 1), "success", 1_000));
    expect(appendVoiceoverMonitorEvent([], events[0])).toHaveLength(1);
    expect(appendVoiceoverMonitorEvent(events.slice(0, 50), event("100", "failure", 2_000))).toHaveLength(50);
  });

  it("rejects malformed persisted monitoring data", () => {
    expect(parseVoiceoverMonitoring("not-json")).toEqual([]);
    expect(parseVoiceoverMonitoring(JSON.stringify([{ id: "x", outcome: "unknown" }]))).toEqual([]);
  });
});
