export type EnhanceSettings = {
  sharpen: number; // 0..100 unsharp-mask amount
  clarity: number; // 0..100 local-contrast (mid-tone detail)
  contrast: number; // 50..150 (%)
  saturation: number; // 0..200 (%)
  vibrance: number; // 0..100 smart saturation (protects already-saturated colors)
  brightness: number; // 50..150 (%)
  smoothing: number; // 0..100 edge-aware denoise strength
  warmth: number; // -50..50 color temperature shift
};

export const DEFAULT_SETTINGS: EnhanceSettings = {
  sharpen: 45,
  clarity: 25,
  contrast: 108,
  saturation: 112,
  vibrance: 20,
  brightness: 102,
  smoothing: 15,
  warmth: 0,
};

export const PRESETS: {
  id: string;
  labelMy: string;
  labelEn: string;
  settings: EnhanceSettings;
}[] = [
  {
    id: "hok-crisp",
    labelMy: "HoK Gameplay Crisp (ဂိမ်း ကြည်လင်)",
    labelEn: "HoK Gameplay Crisp",
    settings: {
      sharpen: 70,
      clarity: 45,
      contrast: 114,
      saturation: 118,
      vibrance: 30,
      brightness: 103,
      smoothing: 20,
      warmth: 0,
    },
  },
  {
    id: "tiktok-crisp",
    labelMy: "TikTok Crisp (ကြည်လင်)",
    labelEn: "TikTok Crisp",
    settings: {
      sharpen: 60,
      clarity: 35,
      contrast: 112,
      saturation: 116,
      vibrance: 25,
      brightness: 103,
      smoothing: 25,
      warmth: 2,
    },
  },
  {
    id: "vivid-gaming",
    labelMy: "Vivid Gaming (အရောင်တောက်)",
    labelEn: "Vivid Gaming",
    settings: {
      sharpen: 45,
      clarity: 30,
      contrast: 116,
      saturation: 132,
      vibrance: 45,
      brightness: 104,
      smoothing: 10,
      warmth: 4,
    },
  },
  {
    id: "low-light",
    labelMy: "Low-light (အလင်းနည်း)",
    labelEn: "Low-light",
    settings: {
      sharpen: 35,
      clarity: 20,
      contrast: 106,
      saturation: 112,
      vibrance: 20,
      brightness: 118,
      smoothing: 55,
      warmth: 6,
    },
  },
  {
    id: "restore",
    labelMy: "Old Video Restore (ဗီဒီယိုဟောင်း ပြင်ရန်)",
    labelEn: "Old Video Restore",
    settings: {
      sharpen: 55,
      clarity: 40,
      contrast: 118,
      saturation: 122,
      vibrance: 35,
      brightness: 106,
      smoothing: 45,
      warmth: -4,
    },
  },
  {
    id: "anime",
    labelMy: "Anime (ကာတွန်း)",
    labelEn: "Anime",
    settings: {
      sharpen: 65,
      clarity: 25,
      contrast: 110,
      saturation: 128,
      vibrance: 40,
      brightness: 104,
      smoothing: 35,
      warmth: 0,
    },
  },
  {
    id: "soft",
    labelMy: "Soft (နူးညံ့)",
    labelEn: "Soft",
    settings: {
      sharpen: 15,
      clarity: 5,
      contrast: 103,
      saturation: 105,
      vibrance: 10,
      brightness: 105,
      smoothing: 40,
      warmth: 3,
    },
  },
  {
    id: "original",
    labelMy: "မူရင်း (Original)",
    labelEn: "Original",
    settings: {
      sharpen: 0,
      clarity: 0,
      contrast: 100,
      saturation: 100,
      vibrance: 0,
      brightness: 100,
      smoothing: 0,
      warmth: 0,
    },
  },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Merge unknown/partial stored settings into a valid settings object. */
export function normalizeSettings(raw: unknown): EnhanceSettings {
  const s = (raw ?? {}) as Partial<Record<keyof EnhanceSettings, unknown>>;
  const num = (key: keyof EnhanceSettings, lo: number, hi: number) => {
    const v =
      typeof s[key] === "number" && Number.isFinite(s[key])
        ? (s[key] as number)
        : DEFAULT_SETTINGS[key];
    return clamp(Math.round(v), lo, hi);
  };
  return {
    sharpen: num("sharpen", 0, 100),
    clarity: num("clarity", 0, 100),
    contrast: num("contrast", 50, 150),
    saturation: num("saturation", 0, 200),
    vibrance: num("vibrance", 0, 100),
    brightness: num("brightness", 50, 150),
    smoothing: num("smoothing", 0, 100),
    warmth: num("warmth", -50, 50),
  };
}

export type FrameStats = {
  meanLuma: number; // 0..1
  lumaStdDev: number; // 0..~0.5
  meanSaturation: number; // 0..1
};

/**
 * Pick enhancement settings from simple frame statistics (histogram-based
 * auto-enhance). Dark/flat/dull frames get stronger correction; already
 * bright, contrasty, colorful frames get a gentle touch.
 */
export function autoEnhanceSettings(stats: FrameStats): EnhanceSettings {
  const mean = clamp(stats.meanLuma, 0.02, 0.98);
  const std = clamp(stats.lumaStdDev, 0.01, 0.5);
  const sat = clamp(stats.meanSaturation, 0, 1);
  // Aim mean luma toward ~0.48, but never push brightness extremes.
  const brightness = clamp(Math.round(100 + (0.48 - mean) * 55), 92, 122);
  // Flat frames (low std) need more contrast + clarity.
  const contrast = clamp(Math.round(124 - std * 90), 104, 122);
  const clarity = clamp(Math.round(58 - std * 110), 15, 50);
  // Dull frames need saturation/vibrance; colorful frames need little.
  const saturation = clamp(Math.round(138 - sat * 70), 104, 132);
  const vibrance = clamp(Math.round(52 - sat * 55), 10, 45);
  // Dark frames are usually noisier -> more denoise, slightly less sharpen.
  const smoothing = mean < 0.3 ? 45 : mean < 0.42 ? 28 : 15;
  const sharpen = mean < 0.3 ? 40 : 55;
  return { sharpen, clarity, contrast, saturation, vibrance, brightness, smoothing, warmth: 0 };
}

/** Compute frame stats from RGBA pixel data (sampled). */
export function frameStatsFromPixels(data: Uint8ClampedArray): FrameStats {
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  let satSum = 0;
  const step = 4 * 7; // sample every 7th pixel
  for (let i = 0; i + 2 < data.length; i += step) {
    const r = data[i]! / 255;
    const g = data[i + 1]! / 255;
    const b = data[i + 2]! / 255;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += luma;
    sumSq += luma * luma;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    satSum += mx === 0 ? 0 : (mx - mn) / mx;
    n++;
  }
  if (n === 0) return { meanLuma: 0.5, lumaStdDev: 0.2, meanSaturation: 0.3 };
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  return { meanLuma: mean, lumaStdDev: Math.sqrt(variance), meanSaturation: satSum / n };
}

/** CSS filter fallback (used only when WebGL is unavailable). */
export function cssFilter(s: EnhanceSettings): string {
  const blur = s.smoothing > 0 ? ` blur(${(s.smoothing / 100) * 0.5}px)` : "";
  const contrast = s.contrast + s.sharpen * 0.06 + s.clarity * 0.05;
  const saturate = s.saturation + s.vibrance * 0.25;
  return `brightness(${s.brightness}%) contrast(${contrast}%) saturate(${saturate}%)${blur}`;
}

/** Canvas 2d filter string for the non-WebGL export fallback. */
export function canvasFilter(s: EnhanceSettings): string {
  return `brightness(${s.brightness}%) contrast(${s.contrast + s.clarity * 0.05}%) saturate(${s.saturation + s.vibrance * 0.25}%)`;
}

/**
 * Unsharp-mask style sharpening on ImageData (fallback path).
 * amount 0..100. Operates in place.
 */
export function sharpenImageData(imageData: ImageData, amount: number): ImageData {
  if (amount <= 0) return imageData;
  const { width, height, data } = imageData;
  const src = new Uint8ClampedArray(data);
  const k = (amount / 100) * 0.9;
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
          src[i + c]! * center -
          k * (src[up + c]! + src[down + c]! + src[left + c]! + src[right + c]!);
      }
    }
  }
  return imageData;
}

export type ExportScale = "original" | "720p" | "1080p" | "1440p" | "2160p";

export function targetDimensions(
  videoWidth: number,
  videoHeight: number,
  scale: ExportScale,
): { width: number; height: number } {
  // H.264/VP8 encoders (especially Android hardware encoders) reject odd
  // dimensions, so every export size is forced even.
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (scale === "original" || videoWidth === 0 || videoHeight === 0) {
    return { width: even(videoWidth), height: even(videoHeight) };
  }
  const targetShort =
    scale === "720p" ? 720 : scale === "1080p" ? 1080 : scale === "1440p" ? 1440 : 2160;
  const short = Math.min(videoWidth, videoHeight);
  if (short >= targetShort) return { width: even(videoWidth), height: even(videoHeight) };
  const ratio = targetShort / short;
  return { width: even(videoWidth * ratio), height: even(videoHeight * ratio) };
}

/**
 * Cap export dimensions so a phone GPU/encoder does not run out of memory
 * or stall. Mobile (Android/iOS) is capped at 1080p short side, desktop at
 * 2160p. Returns the (possibly reduced) size and whether it was capped.
 */
export function capExportDimensions(
  width: number,
  height: number,
  isMobile: boolean,
): { width: number; height: number; capped: boolean } {
  const maxShort = isMobile ? 1080 : 2160;
  const short = Math.min(width, height);
  if (short <= maxShort) return { width, height, capped: false };
  const ratio = maxShort / short;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(width * ratio), height: even(height * ratio), capped: true };
}

/** High-bitrate target so the encoder does not throw away the enhancement. */
export function recommendedBitrate(width: number, height: number, fps: number): number {
  const pixels = width * height;
  // ~0.16 bits/pixel/frame: high quality but within what a phone hardware
  // encoder can sustain in real time alongside the GL pass (1080p ≈ 10 Mbps).
  // The old 0.28 factor asked Android encoders for ~17 Mbps at 1080p and
  // 45 Mbps at 4K, which made MediaRecorder fail/stall on phones.
  const bps = pixels * 0.16 * Math.max(24, fps);
  return Math.round(clamp(bps, 3_000_000, 24_000_000));
}

export function estimateFileSizeMB(bitrateBps: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.round((((bitrateBps / 8) * durationSec) / 1_000_000) * 10) / 10;
}

/**
 * Supported MediaRecorder mime types, best first. Plain "video/mp4" comes
 * before codec-qualified variants: on Android Chrome a codec string naming
 * an audio codec (mp4a) makes recorder.start() throw when the stream has
 * no audio track, and VP9 software encoding is far too slow on phones.
 * Callers should try each in order until one actually starts.
 */
export function recorderMimeCandidates(): string[] {
  if (typeof MediaRecorder === "undefined") return [];
  const candidates = [
    "video/mp4",
    "video/mp4;codecs=avc1.640028",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/webm;codecs=vp9,opus",
  ];
  return candidates.filter((type) => {
    try {
      return MediaRecorder.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

export function pickRecorderMimeType(): string | null {
  return recorderMimeCandidates()[0] ?? null;
}

export function extensionForMime(mime: string): string {
  return mime.includes("mp4") ? "mp4" : "webm";
}

/** Snap a measured frame rate to a common value (24..60), default 30. */
export function snapFps(measured: number): number {
  if (!Number.isFinite(measured) || measured < 10) return 30;
  const common = [24, 25, 30, 48, 50, 60];
  let best = 30;
  for (const fps of common) {
    if (Math.abs(fps - measured) < Math.abs(best - measured)) best = fps;
  }
  return best;
}

/** Bitrates to try, best first, de-duplicated (encoder may reject high ones). */
export function exportBitrateLadder(width: number, height: number, fps: number): number[] {
  const base = recommendedBitrate(width, height, fps);
  const ladder = [base, Math.round(base * 0.65), Math.round(base * 0.4), 3_000_000];
  return [...new Set(ladder.filter((bps) => bps >= 1_000_000))].sort((a, b) => b - a);
}

/** Dimensions for the automatic retry after a failed export: cap at 720p. */
export function retryDimensions(width: number, height: number): { width: number; height: number } {
  const { width: w, height: h } = capExportDimensions(width, height, true);
  const short = Math.min(w, h);
  if (short <= 720) return { width: w, height: h };
  const ratio = 720 / short;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(w * ratio), height: even(h * ratio) };
}

/** Safe download base name from the source file name. */
export function sanitizeFileBase(name: string | null | undefined): string {
  const base = (name ?? "video")
    .replace(/\.[^.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();
  return base || "video";
}

/** Export progress 0..100, or null when duration is unknown (e.g. Infinity). */
export function progressPercent(currentTime: number, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return Math.min(100, Math.max(0, (currentTime / duration) * 100));
}
