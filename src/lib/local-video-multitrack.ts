export type AudioTimelineSettings = {
  startAt: number;
  trimStart: number;
  trimEnd: number;
  sourceDuration: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
};

export type TextTimelineLayer = {
  id: string;
  text: string;
  startAt: number;
  endAt: number;
  fontSize: number;
  color: string;
  position: "top" | "center" | "bottom";
};

export type AudioPlaybackState = {
  active: boolean;
  sourceTime: number;
  volume: number;
};

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export function normalizeAudioSettings(
  settings: Partial<AudioTimelineSettings>,
  sourceDuration: number,
): AudioTimelineSettings {
  const duration = Math.max(0, finiteOr(sourceDuration, 0));
  const trimStart = Math.min(duration, Math.max(0, finiteOr(settings.trimStart ?? 0, 0)));
  const requestedEnd = finiteOr(settings.trimEnd ?? 0, 0);
  const trimEnd = requestedEnd > trimStart ? Math.min(duration, requestedEnd) : duration;
  const clipDuration = Math.max(0, trimEnd - trimStart);
  return {
    startAt: Math.max(0, finiteOr(settings.startAt ?? 0, 0)),
    trimStart,
    trimEnd,
    sourceDuration: duration,
    volume: Math.min(1, Math.max(0, finiteOr(settings.volume ?? 1, 1))),
    fadeIn: Math.min(clipDuration, Math.max(0, finiteOr(settings.fadeIn ?? 0, 0))),
    fadeOut: Math.min(clipDuration, Math.max(0, finiteOr(settings.fadeOut ?? 0, 0))),
  };
}

export function getAudioPlaybackState(
  settings: AudioTimelineSettings,
  timelineTime: number,
): AudioPlaybackState {
  if (!Number.isFinite(timelineTime) || timelineTime < settings.startAt) {
    return { active: false, sourceTime: settings.trimStart, volume: 0 };
  }
  const elapsed = timelineTime - settings.startAt;
  const duration = Math.max(0, settings.trimEnd - settings.trimStart);
  if (elapsed >= duration) {
    return { active: false, sourceTime: settings.trimEnd, volume: 0 };
  }
  let fade = 1;
  if (settings.fadeIn > 0 && elapsed < settings.fadeIn) fade = Math.min(fade, elapsed / settings.fadeIn);
  const remaining = duration - elapsed;
  if (settings.fadeOut > 0 && remaining < settings.fadeOut) fade = Math.min(fade, remaining / settings.fadeOut);
  return {
    active: true,
    sourceTime: settings.trimStart + elapsed,
    volume: Math.min(1, Math.max(0, settings.volume * fade)),
  };
}

export function getActiveTextLayers(layers: TextTimelineLayer[], timelineTime: number): TextTimelineLayer[] {
  if (!Number.isFinite(timelineTime) || timelineTime < 0) return [];
  return layers.filter((layer) =>
    layer.text.trim().length > 0 &&
    Number.isFinite(layer.startAt) &&
    Number.isFinite(layer.endAt) &&
    timelineTime >= layer.startAt &&
    timelineTime < layer.endAt
  );
}

export function getActiveTextLayer(layers: TextTimelineLayer[], timelineTime: number): TextTimelineLayer | null {
  return getActiveTextLayers(layers, timelineTime)[0] ?? null;
}

export function validateTextTimelineLayer(layer: TextTimelineLayer): void {
  if (!layer.id.trim()) throw new Error("Text layer ID is required.");
  if (!Number.isFinite(layer.startAt) || !Number.isFinite(layer.endAt) || layer.startAt < 0 || layer.endAt <= layer.startAt) {
    throw new Error("Text layer timing must be a valid positive range.");
  }
  if (!Number.isFinite(layer.fontSize) || layer.fontSize < 12 || layer.fontSize > 96) {
    throw new Error("Text size must be between 12 and 96 pixels.");
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(layer.color)) throw new Error("Text color must be a six-digit hex color.");
}


export type CaptionImportSegment = {
  start: number;
  end: number;
  text: string;
};

export function createTextLayersFromCaptions(
  segments: CaptionImportSegment[],
  timelineDuration: number,
  createId: (index: number) => string,
): TextTimelineLayer[] {
  if (!Number.isFinite(timelineDuration) || timelineDuration <= 0) return [];
  return segments.flatMap((segment, index) => {
    if (
      !Number.isFinite(segment.start) ||
      !Number.isFinite(segment.end) ||
      segment.end <= segment.start ||
      typeof segment.text !== "string" ||
      !segment.text.trim()
    ) return [];
    const startAt = Math.max(0, segment.start);
    const endAt = Math.min(timelineDuration, segment.end);
    if (endAt <= startAt) return [];
    return [{
      id: createId(index),
      text: segment.text.trim(),
      startAt,
      endAt,
      fontSize: 28,
      color: "#ffffff",
      position: "bottom" as const,
    }];
  });
}
