export type LocalExportResolution = "720" | "1080" | "1440" | "2160";
export type LocalExportFps = 24 | 30 | 60;

export type LocalExportSettings = {
  resolution: LocalExportResolution;
  fps: LocalExportFps;
  videoBitrateMbps: number;
  audioBitrateKbps: number;
};

export type ExportDimensions = { width: number; height: number };

export function getExportDimensions(
  sourceWidth: number,
  sourceHeight: number,
  resolution: LocalExportResolution,
): ExportDimensions {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error("Source video dimensions must be positive finite numbers.");
  }
  const targetLongEdge = Number(resolution) * 16 / 9;
  const scale = targetLongEdge / Math.max(sourceWidth, sourceHeight);
  const width = Math.max(2, Math.round((sourceWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((sourceHeight * scale) / 2) * 2);
  if (width > 4096 || height > 4096) throw new Error("Output dimensions exceed the 4K limit.");
  return { width, height };
}

export function estimateLocalExportBytes(
  durationSeconds: number,
  videoBitrateMbps: number,
  audioBitrateKbps: number,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Export duration must be positive.");
  if (!Number.isFinite(videoBitrateMbps) || videoBitrateMbps < 2 || videoBitrateMbps > 50) {
    throw new Error("Video bitrate must be between 2 and 50 Mbps.");
  }
  if (![128, 192, 256, 320].includes(audioBitrateKbps)) throw new Error("Unsupported audio bitrate.");
  const bitsPerSecond = videoBitrateMbps * 1_000_000 + audioBitrateKbps * 1_000;
  return Math.ceil(durationSeconds * bitsPerSecond / 8 * 1.02);
}

export function getMp4RecorderMimeType(
  isTypeSupported: (mimeType: string) => boolean,
  hasAudio = true,
): string | null {
  const candidates = hasAudio
    ? ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4"]
    : ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4"];
  return candidates.find(isTypeSupported) ?? null;
}

export function validateLocalExportDuration(durationSeconds: number, estimatedBytes: number): void {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 600) {
    throw new Error("Local MP4 export supports timelines up to 10 minutes.");
  }
  if (!Number.isFinite(estimatedBytes) || estimatedBytes <= 0 || estimatedBytes > 1_073_741_824) {
    throw new Error("Estimated MP4 size exceeds the 1 GB local export safety limit. Lower the bitrate or shorten the timeline.");
  }
}
