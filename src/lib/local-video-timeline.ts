export type TimelineClip = {
  id: string;
  name: string;
  sourceKey: string;
  start: number;
  end: number;
  sourceDuration: number;
  speed?: number;
  filter?: "none" | "grayscale" | "sepia" | "vivid" | "cinematic" | "bright";
  transitionIn?: number;
  transitionOut?: number;
  transitionEffect?: "fade" | "zoom" | "slide-left" | "slide-right";
  videoVolume?: number;
  videoMuted?: boolean;
  rotation?: number;
  mirrorHorizontal?: boolean;
  mirrorVertical?: boolean;
  zoom?: number;
  panX?: number;
  panY?: number;
};

export type ClipTransform = {
  rotation: 0 | 90 | 180 | 270;
  mirrorHorizontal: boolean;
  mirrorVertical: boolean;
  zoom: number;
  panX: number;
  panY: number;
};

export function getClipTransform(clip: TimelineClip | undefined): ClipTransform {
  const rawRotation = clip?.rotation ?? 0;
  const rotation = rawRotation === 90 || rawRotation === 180 || rawRotation === 270 ? rawRotation : 0;
  const zoom = Number.isFinite(clip?.zoom) ? Math.min(2, Math.max(1, clip?.zoom ?? 1)) : 1;
  const panX = Number.isFinite(clip?.panX) ? Math.min(1, Math.max(-1, clip?.panX ?? 0)) : 0;
  const panY = Number.isFinite(clip?.panY) ? Math.min(1, Math.max(-1, clip?.panY ?? 0)) : 0;
  return {
    rotation,
    mirrorHorizontal: clip?.mirrorHorizontal === true,
    mirrorVertical: clip?.mirrorVertical === true,
    zoom,
    panX: zoom === 1 ? 0 : panX,
    panY: zoom === 1 ? 0 : panY,
  };
}

export function getClipPreviewTransformCss(
  clip: TimelineClip | undefined,
  sourceWidth: number,
  sourceHeight: number,
  containerWidth: number,
  containerHeight: number,
  motion: ClipTransitionMotion = { scale: 1, translateX: 0, translateY: 0 },
): string {
  const transform = getClipTransform(clip);
  let rotationFit = 1;
  if ((transform.rotation === 90 || transform.rotation === 270)
    && sourceWidth > 0 && sourceHeight > 0 && containerWidth > 0 && containerHeight > 0) {
    const objectFitScale = Math.min(containerWidth / sourceWidth, containerHeight / sourceHeight);
    const contentWidth = sourceWidth * objectFitScale;
    const contentHeight = sourceHeight * objectFitScale;
    rotationFit = Math.min(1, containerWidth / contentHeight, containerHeight / contentWidth);
  }
  const translateX = transform.panX * (transform.zoom - 1) * 50 + motion.translateX;
  const translateY = transform.panY * (transform.zoom - 1) * 50 + motion.translateY;
  return `translate(${translateX}%, ${translateY}%) rotate(${transform.rotation}deg) scale(${rotationFit * transform.zoom * motion.scale}) scaleX(${transform.mirrorHorizontal ? -1 : 1}) scaleY(${transform.mirrorVertical ? -1 : 1})`;
}

export function getClipVideoVolume(clip: TimelineClip): number {
  if (clip.videoMuted) return 0;
  const volume = clip.videoVolume ?? 1;
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
}

export function getClipSpeed(clip: TimelineClip): number {
  const speed = clip.speed ?? 1;
  return Number.isFinite(speed) && speed >= 0.25 && speed <= 2 ? speed : 1;
}

export function getTimelineClipDuration(clip: TimelineClip): number {
  return Math.max(0, clip.end - clip.start) / getClipSpeed(clip);
}

export function validateClipSpeed(speed: number): void {
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 2) throw new Error("Clip speed must be between 0.25x and 2x.");
}

export function getClipFilterCss(filter: TimelineClip["filter"]): string {
  switch (filter) {
    case "grayscale": return "grayscale(1)";
    case "sepia": return "sepia(0.85)";
    case "vivid": return "saturate(1.35) contrast(1.08)";
    case "cinematic": return "contrast(1.15) saturate(0.85) brightness(0.95)";
    case "bright": return "brightness(1.15) contrast(1.05)";
    default: return "none";
  }
}

export type ClipTransitionMotion = { scale: number; translateX: number; translateY: number };

export function getClipTransitionMotion(clip: TimelineClip, sourceTime: number): ClipTransitionMotion {
  if (!Number.isFinite(sourceTime)) return { scale: 1, translateX: 0, translateY: 0 };
  const speed = getClipSpeed(clip);
  const elapsed = Math.max(0, (sourceTime - clip.start) / speed);
  const duration = getTimelineClipDuration(clip);
  const fadeIn = Math.min(2, duration, Math.max(0, clip.transitionIn ?? 0));
  const fadeOut = Math.min(2, duration, Math.max(0, clip.transitionOut ?? 0));
  let progress: number | null = null;
  let entering = false;
  if (fadeIn > 0 && elapsed < fadeIn) {
    progress = Math.min(1, Math.max(0, elapsed / fadeIn));
    entering = true;
  } else if (fadeOut > 0 && elapsed > duration - fadeOut) {
    progress = Math.min(1, Math.max(0, (elapsed - (duration - fadeOut)) / fadeOut));
  }
  if (progress === null) return { scale: 1, translateX: 0, translateY: 0 };
  switch (clip.transitionEffect ?? "fade") {
    case "zoom":
      return { scale: entering ? 1.12 - 0.12 * progress : 1 + 0.12 * progress, translateX: 0, translateY: 0 };
    case "slide-left":
      return { scale: 1, translateX: entering ? (progress - 1) * 100 : progress * 100, translateY: 0 };
    case "slide-right":
      return { scale: 1, translateX: entering ? (1 - progress) * 100 : -progress * 100, translateY: 0 };
    default:
      return { scale: 1, translateX: 0, translateY: 0 };
  }
}

export function getClipTransitionOpacity(clip: TimelineClip, sourceTime: number): number {
  if (!Number.isFinite(sourceTime) || (clip.transitionEffect ?? "fade") !== "fade") return 0;
  const speed = getClipSpeed(clip);
  const elapsed = Math.max(0, (sourceTime - clip.start) / speed);
  const duration = getTimelineClipDuration(clip);
  const fadeIn = Math.min(2, duration, Math.max(0, clip.transitionIn ?? 0));
  const fadeOut = Math.min(2, duration, Math.max(0, clip.transitionOut ?? 0));
  let opacity = 0;
  if (fadeIn > 0 && elapsed < fadeIn) opacity = Math.max(opacity, 1 - elapsed / fadeIn);
  if (fadeOut > 0 && elapsed > duration - fadeOut) opacity = Math.max(opacity, (elapsed - (duration - fadeOut)) / fadeOut);
  return Math.min(1, Math.max(0, opacity));
}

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
    elapsed += getTimelineClipDuration(clip);
  }
  return elapsed;
}

export function getTimelineClipAtTime(clips: TimelineClip[], timelineTime: number): { clip: TimelineClip; offset: number } | null {
  if (!Number.isFinite(timelineTime) || timelineTime < 0) return null;
  let elapsed = 0;
  for (const clip of clips) {
    const duration = getTimelineClipDuration(clip);
    if (timelineTime < elapsed + duration || (timelineTime === elapsed + duration && clip === clips[clips.length - 1])) {
      return { clip, offset: Math.min(duration, Math.max(0, timelineTime - elapsed)) };
    }
    elapsed += duration;
  }
  return null;
}

export function getTimelineDuration(clips: TimelineClip[]): number {
  return clips.reduce((total, clip) => total + getTimelineClipDuration(clip), 0);
}
