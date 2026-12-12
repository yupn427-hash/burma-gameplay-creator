export type VoiceoverGenerationOutcome = "success" | "failure" | "cancelled";
export type VoiceoverErrorCategory = "quota" | "network" | "timeout" | "server" | "other";

export type VoiceoverGenerationEvent = {
  id: string;
  createdAt: number;
  outcome: VoiceoverGenerationOutcome;
  language: "my" | "en" | "mixed";
  voice: string;
  chunkCount: number;
  durationMs: number;
  errorCategory?: VoiceoverErrorCategory;
};

export type VoiceoverMonitoringSummary = {
  total: number;
  success: number;
  failure: number;
  cancelled: number;
  successRate: number;
  averageSuccessDurationMs: number;
  lastFailureAt: number | null;
};

export const VOICEOVER_MONITORING_KEY = "bgc-voiceover-monitoring-v1";
export const MAX_VOICEOVER_MONITOR_EVENTS = 50;

export function parseVoiceoverMonitoring(raw: string | null): VoiceoverGenerationEvent[] {
  if (!raw || raw.length > 50_000) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is VoiceoverGenerationEvent =>
      !!item
      && typeof item === "object"
      && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 100
      && typeof item.createdAt === "number" && Number.isSafeInteger(item.createdAt) && item.createdAt >= 0
      && (item.outcome === "success" || item.outcome === "failure" || item.outcome === "cancelled")
      && (item.language === "my" || item.language === "en" || item.language === "mixed")
      && typeof item.voice === "string" && item.voice.length <= 40
      && Number.isSafeInteger(item.chunkCount) && item.chunkCount >= 0 && item.chunkCount <= 128
      && Number.isSafeInteger(item.durationMs) && item.durationMs >= 0 && item.durationMs <= 3_600_000
      && (item.errorCategory === undefined
        || item.errorCategory === "quota" || item.errorCategory === "network"
        || item.errorCategory === "timeout" || item.errorCategory === "server" || item.errorCategory === "other")
    ).slice(0, MAX_VOICEOVER_MONITOR_EVENTS);
  } catch {
    return [];
  }
}

export function classifyVoiceoverError(message: string): VoiceoverErrorCategory {
  if (/quota|429|rate.?limit|free tier/i.test(message)) return "quota";
  if (/network|failed to fetch|fetch failed|connection|offline/i.test(message)) return "network";
  if (/timeout|timed out|504/i.test(message)) return "timeout";
  if (/http 5\d\d|server|502|503/i.test(message)) return "server";
  return "other";
}

export function appendVoiceoverMonitorEvent(
  events: VoiceoverGenerationEvent[],
  event: VoiceoverGenerationEvent,
): VoiceoverGenerationEvent[] {
  return [event, ...events.filter((item) => item.id !== event.id)]
    .slice(0, MAX_VOICEOVER_MONITOR_EVENTS);
}

export function summarizeVoiceoverMonitoring(
  events: VoiceoverGenerationEvent[],
): VoiceoverMonitoringSummary {
  const success = events.filter((event) => event.outcome === "success");
  const failure = events.filter((event) => event.outcome === "failure");
  const cancelled = events.filter((event) => event.outcome === "cancelled");
  const averageSuccessDurationMs = success.length
    ? Math.round(success.reduce((total, event) => total + event.durationMs, 0) / success.length)
    : 0;
  return {
    total: events.length,
    success: success.length,
    failure: failure.length,
    cancelled: cancelled.length,
    successRate: events.length ? Math.round(success.length / events.length * 100) : 0,
    averageSuccessDurationMs,
    lastFailureAt: failure.reduce<number | null>(
      (latest, event) => latest === null || event.createdAt > latest ? event.createdAt : latest,
      null,
    ),
  };
}
