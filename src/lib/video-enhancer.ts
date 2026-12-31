export type EnhanceSettings = {
  sharpen: number; // 0..100
  contrast: number; // 50..150 (%)
  saturation: number; // 0..200 (%)
  brightness: number; // 50..150 (%)
  smoothing: number; // 0..100 denoise-ish blur blend
};

export const DEFAULT_SETTINGS: EnhanceSettings = {
  sharpen: 35,
  contrast: 108,
  saturation: 115,
  brightness: 102,
  smoothing: 0,
};

export const PRESETS: {
  id: string;
  labelMy: string;
  labelEn: string;
  settings: EnhanceSettings;
}[] = [
  {
    id: "tiktok-crisp",
    labelMy: "TikTok Crisp (ကြည်လင်)",
    labelEn: "TikTok Crisp",
    settings: { sharpen: 55, contrast: 112, saturation: 118, brightness: 103, smoothing: 10 },
  },
  {
    id: "vivid-gaming",
    labelMy: "Vivid Gaming (အရောင်တောက်)",
    labelEn: "Vivid Gaming",
    settings: { sharpen: 40, contrast: 115, saturation: 140, brightness: 104, smoothing: 0 },
  },
  {
    id: "soft",
    labelMy: "Soft (နူးညံ့)",
    labelEn: "Soft",
    settings: { sharpen: 15, contrast: 103, saturation: 105, brightness: 105, smoothing: 35 },
  },
  {
    id: "original",
    labelMy: "မူရင်း (Original)",
    labelEn: "Original",
    settings: { sharpen: 0, contrast: 100, saturation: 100, brightness: 100, smoothing: 0 },
  },
];

/** CSS filter string used for live preview. Sharpening is approximated with contrast micro-boost in preview; real sharpening happens on export canvas. */
export function cssFilter(s: EnhanceSettings): string {
  const blur = s.smoothing > 0 ? ` blur(${(s.smoothing / 100) * 0.6}px)` : "";
  const contrast = s.contrast + s.sharpen * 0.08;
  return `brightness(${s.brightness}%) contrast(${contrast}%) saturate(${s.saturation}%)${blur}`;
}

/** Canvas 2d filter string for export (no blur; smoothing handled by downscale-upscale blend). */
export function canvasFilter(s: EnhanceSettings): string {
  return `brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturation}%)`;
}

/**
 * Unsharp-mask style sharpening on ImageData.
 * amount 0..100. Operates in place on a copy-friendly buffer.
 */
export function sharpenImageData(imageData: ImageData, amount: number): ImageData {
  if (amount <= 0) return imageData;
  const { width, height, data } = imageData;
  const src = new Uint8ClampedArray(data);
  const k = (amount / 100) * 0.9; // strength
  const center = 1 + 4 * k;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const up = i - width * 4;
      const down = i + width * 4;
      const left = i - 4;
      const right = i + 4;
      for (let c = 0; c < 3; c++) {
        data[i + c] =
          src[i + c] * center - k * (src[up + c] + src[down + c] + src[left + c] + src[right + c]);
      }
    }
  }
  return imageData;
}

export type ExportScale = "original" | "720p" | "1080p" | "1440p";

export function targetDimensions(
  videoWidth: number,
  videoHeight: number,
  scale: ExportScale,
): { width: number; height: number } {
  if (scale === "original" || videoWidth === 0 || videoHeight === 0) {
    return { width: videoWidth, height: videoHeight };
  }
  const targetShort = scale === "720p" ? 720 : scale === "1080p" ? 1080 : 1440;
  const short = Math.min(videoWidth, videoHeight);
  if (short >= targetShort) return { width: videoWidth, height: videoHeight };
  const ratio = targetShort / short;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(videoWidth * ratio), height: even(videoHeight * ratio) };
}

export function pickRecorderMimeType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/mp4;codecs=avc1.640028,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // ignore
    }
  }
  return null;
}

export function extensionForMime(mime: string): string {
  return mime.includes("mp4") ? "mp4" : "webm";
}
