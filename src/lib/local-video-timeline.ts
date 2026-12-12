export type TimelineClip = {
  id: string;
  name: string;
  sourceKey: string;
  start: number;
  end: number;
  sourceDuration: number;
};

export function validateClipRange(start: number, end: number, sourceDuration: number): void {
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) throw new Error("Video duration must be a positive finite number.");
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("Clip boundaries must be finite numbers.");
  if (start < 0 || end > sourceDuration || end <= start) throw new Error("Clip range must be inside the source video and have positive duration.");
}

export function trimTimelineClip<T extends TimelineClip>(clip: T, start: number, end: number): T {
  validateClipRange(start, end, clip.sourceDuration);
  return { ...clip, start, end };
}

export function splitTimelineClip<T extends TimelineClip>(clip: T, at: number, secondId: string): [T, T] {
  if (!Number.isFinite(at) || at <= clip.start || at >= clip.end) {
    throw new Error("Split position must be strictly inside the clip.");
  }
  return [
    { ...clip, end: at },
    { ...clip, id: secondId, start: at },
  ];
}

export function moveTimelineClip<T extends TimelineClip>(clips: T[], clipId: string, offset: -1 | 1): T[] {
  const index = clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) throw new Error("Timeline clip was not found.");
  const target = index + offset;
  if (target < 0 || target >= clips.length) return clips;
  const next = [...clips];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function removeTimelineClip<T extends TimelineClip>(clips: T[], clipId: string): T[] {
  return clips.filter((clip) => clip.id !== clipId);
}

export function getTimelineClipStart(clips: TimelineClip[], clipId: string): number {
  let elapsed = 0;
  for (const clip of clips) {
    if (clip.id === clipId) return elapsed;
    elapsed += Math.max(0, clip.end - clip.start);
  }
  return elapsed;
}

export function getTimelineClipAtTime(clips: TimelineClip[], timelineTime: number): { clip: TimelineClip; offset: number } | null {
  if (!Number.isFinite(timelineTime) || timelineTime < 0) return null;
  let elapsed = 0;
  for (const clip of clips) {
    const duration = Math.max(0, clip.end - clip.start);
    if (timelineTime < elapsed + duration || (timelineTime === elapsed + duration && clip === clips[clips.length - 1])) {
      return { clip, offset: Math.min(duration, Math.max(0, timelineTime - elapsed)) };
    }
    elapsed += duration;
  }
  return null;
}

export function getTimelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((total, clip) => total + Math.max(0, clip.end - clip.start), 0);
}
