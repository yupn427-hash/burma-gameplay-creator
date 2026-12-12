export type VoiceoverQualityLanguage = "my" | "en" | "mixed";

export type VoiceoverScriptCheck = {
  id: string;
  severity: "warning" | "suggestion";
  evidence: string;
  message: string;
};

export type VoiceoverScriptPreflight = {
  status: "ready" | "review";
  checks: VoiceoverScriptCheck[];
  burmeseCharacters: number;
  englishWords: number;
  estimatedCharacters: number;
};

export type VoiceoverAudioQuality = {
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  peakDbfs: number;
  rmsDbfs: number;
  clippedSamples: number;
  silentWindows: number;
  analyzedWindows: number;
  findings: Array<{
    id: string;
    severity: "warning" | "suggestion";
    message: string;
  }>;
};

type PcmWavInfo = {
  sampleRate: number;
  channels: number;
  blockAlign: number;
  dataOffset: number;
  dataBytes: number;
  durationSeconds: number;
};

const MAX_ANALYZED_WAV_BYTES = 24_000_000;
const MAX_AUDIO_SECONDS = 600;
const SILENCE_THRESHOLD_DBFS = -55;
const CLIPPING_THRESHOLD = 32_760;

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

async function readSlice(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  const part = blob.slice(start, end);
  if (typeof part.arrayBuffer === "function") {
    return new Uint8Array(await part.arrayBuffer());
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The browser could not read the WAV data."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The browser failed to read the WAV data."));
    reader.onabort = () => reject(new Error("Reading the WAV data was aborted."));
    reader.readAsArrayBuffer(part);
  });
  return new Uint8Array(buffer);
}

async function inspectPcmWav(blob: Blob): Promise<PcmWavInfo> {
  if (blob.size < 44 || blob.size > MAX_ANALYZED_WAV_BYTES) {
    throw new Error("WAV file must be between 44 bytes and 24 MB for quality analysis.");
  }

  const header = await readSlice(blob, 0, 12);
  const headerView = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (fourCC(header, 0) !== "RIFF" || fourCC(header, 8) !== "WAVE"
    || headerView.getUint32(4, true) !== blob.size - 8) {
    throw new Error("WAV RIFF header is invalid or incomplete.");
  }

  let offset = 12;
  let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | null = null;
  let dataOffset = -1;
  let dataBytes = 0;

  while (offset + 8 <= blob.size) {
    const chunkHeader = await readSlice(blob, offset, offset + 8);
    const chunkView = new DataView(chunkHeader.buffer, chunkHeader.byteOffset, chunkHeader.byteLength);
    const chunkId = fourCC(chunkHeader, 0);
    const chunkSize = chunkView.getUint32(4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    const paddedEnd = chunkEnd + (chunkSize & 1);
    if (chunkEnd > blob.size || paddedEnd > blob.size) {
      throw new Error("WAV contains a truncated chunk.");
    }

    if (chunkId === "fmt ") {
      if (format || chunkSize < 16) throw new Error("WAV format chunk is invalid.");
      const fmtBytes = await readSlice(blob, chunkStart, chunkStart + 16);
      const fmt = new DataView(fmtBytes.buffer, fmtBytes.byteOffset, fmtBytes.byteLength);
      if (fmt.getUint16(0, true) !== 1) throw new Error("Only uncompressed PCM WAV is supported.");
      format = {
        channels: fmt.getUint16(2, true),
        sampleRate: fmt.getUint32(4, true),
        byteRate: fmt.getUint32(8, true),
        blockAlign: fmt.getUint16(12, true),
        bitsPerSample: fmt.getUint16(14, true),
      };
    } else if (chunkId === "data") {
      if (dataOffset >= 0 || chunkSize === 0) throw new Error("WAV audio data chunk is invalid.");
      dataOffset = chunkStart;
      dataBytes = chunkSize;
    }
    offset = paddedEnd;
  }

  if (offset !== blob.size || !format || dataOffset < 0) {
    throw new Error("WAV is missing a valid format or audio data chunk.");
  }

  const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
  if ((channels !== 1 && channels !== 2) || sampleRate < 16_000 || sampleRate > 48_000
    || bitsPerSample !== 16 || blockAlign !== channels * 2
    || byteRate !== sampleRate * blockAlign || dataBytes % blockAlign !== 0) {
    throw new Error("WAV must use mono or stereo PCM16 audio at 16–48 kHz.");
  }

  const durationSeconds = dataBytes / byteRate;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_AUDIO_SECONDS) {
    throw new Error("WAV duration is outside the supported 1–10 minute range.");
  }

  return { sampleRate, channels, blockAlign, dataOffset, dataBytes, durationSeconds };
}

function toDbfs(amplitude: number): number {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -120;
}

/**
 * Deterministic preflight checks. These checks identify measurable text risks;
 * they do not claim to verify spelling, facts, or actual spoken pronunciation.
 */
export function analyzeVoiceoverScript(
  script: string,
  language: VoiceoverQualityLanguage,
): VoiceoverScriptPreflight {
  const source = script.trim();
  const burmeseCharacters = (source.match(/[\u1000-\u109F\uAA60-\uAA7F]/g) ?? []).length;
  const englishWords = source.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  const checks: VoiceoverScriptCheck[] = [];

  if (!source) {
    checks.push({
      id: "empty-script",
      severity: "warning",
      evidence: "",
      message: "Add narration text before generating audio.",
    });
  } else {
    if (source.length > 20_000) {
      checks.push({
        id: "script-length",
        severity: "warning",
        evidence: source.slice(0, 80),
        message: "Script exceeds the Voice Over Studio 20,000-character input limit.",
      });
    }

    if (!/[.!?။၊\n]/u.test(source)) {
      checks.push({
        id: "sentence-boundaries",
        severity: "suggestion",
        evidence: source.slice(0, 100),
        message: "No sentence boundary was detected. Add natural pauses or punctuation where appropriate.",
      });
    }

    if (language === "my" && englishWords > 0 && englishWords > burmeseCharacters / 3) {
      checks.push({
        id: "language-mismatch-my",
        severity: "suggestion",
        evidence: source.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/)?.[0] ?? "",
        message: "This Burmese script contains a relatively high amount of English text. Confirm that the code-switching is intentional.",
      });
    } else if (language === "en" && burmeseCharacters > englishWords * 8) {
      checks.push({
        id: "language-mismatch-en",
        severity: "suggestion",
        evidence: source.match(/[\u1000-\u109F\uAA60-\uAA7F]+/u)?.[0] ?? "",
        message: "This English script contains substantial Burmese text. Confirm that the selected language is correct.",
      });
    } else if (language === "mixed" && (burmeseCharacters === 0 || englishWords === 0)) {
      checks.push({
        id: "mixed-language-content",
        severity: "suggestion",
        evidence: source.slice(0, 100),
        message: "Only one language was detected although Mixed language is selected.",
      });
    }
  }

  return {
    status: checks.length > 0 ? "review" : "ready",
    checks,
    burmeseCharacters,
    englishWords,
    estimatedCharacters: source.length,
  };
}

/**
 * Analyze PCM16 WAV in one-second browser-side slices to avoid allocating a
 * second full-size audio buffer. This is technical signal analysis, not speech
 * recognition or a judgment of Burmese pronunciation/naturalness.
 */
export async function analyzeVoiceoverWavQuality(blob: Blob): Promise<VoiceoverAudioQuality> {
  const info = await inspectPcmWav(blob);
  const windowFrames = info.sampleRate;
  const totalFrames = info.dataBytes / info.blockAlign;
  let sumSquares = 0;
  let sampleCount = 0;
  let peak = 0;
  let clippedSamples = 0;
  let silentWindows = 0;
  let analyzedWindows = 0;

  for (let startFrame = 0; startFrame < totalFrames; startFrame += windowFrames) {
    const frameCount = Math.min(windowFrames, totalFrames - startFrame);
    const byteStart = info.dataOffset + startFrame * info.blockAlign;
    const byteEnd = byteStart + frameCount * info.blockAlign;
    const bytes = await readSlice(blob, byteStart, byteEnd);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let windowSquares = 0;
    let windowSamples = 0;

    for (let frame = 0; frame < frameCount; frame += 1) {
      for (let channel = 0; channel < info.channels; channel += 1) {
        const sample = view.getInt16(frame * info.blockAlign + channel * 2, true);
        const magnitude = Math.abs(sample);
        const normalized = magnitude / 32768;
        peak = Math.max(peak, normalized);
        if (magnitude >= CLIPPING_THRESHOLD) clippedSamples += 1;
        const square = normalized * normalized;
        sumSquares += square;
        windowSquares += square;
        sampleCount += 1;
        windowSamples += 1;
      }
    }

    const windowRms = Math.sqrt(windowSquares / Math.max(1, windowSamples));
    if (toDbfs(windowRms) < SILENCE_THRESHOLD_DBFS) silentWindows += 1;
    analyzedWindows += 1;
  }

  const peakDbfs = toDbfs(peak);
  const rmsDbfs = toDbfs(Math.sqrt(sumSquares / Math.max(1, sampleCount)));
  const findings: VoiceoverAudioQuality["findings"] = [];

  if (clippedSamples > 0) {
    findings.push({
      id: "clipping",
      severity: "warning",
      message: `${clippedSamples} PCM sample(s) reached the near-maximum digital level. Listen for possible distortion.`,
    });
  }
  if (silentWindows > 0) {
    findings.push({
      id: "silence",
      severity: "warning",
      message: `${silentWindows} of ${analyzedWindows} one-second window(s) measured below -55 dBFS. Check whether these pauses are intentional.`,
    });
  }
  if (rmsDbfs < -32) {
    findings.push({
      id: "low-level",
      severity: "suggestion",
      message: "Overall RMS level is low. Listen at a normal playback level before applying gain.",
    });
  } else if (rmsDbfs > -8) {
    findings.push({
      id: "high-level",
      severity: "suggestion",
      message: "Overall RMS level is high. Listen for harshness and check the peak level before publishing.",
    });
  }

  return {
    durationSeconds: info.durationSeconds,
    sampleRate: info.sampleRate,
    channels: info.channels,
    peakDbfs: Number(peakDbfs.toFixed(2)),
    rmsDbfs: Number(rmsDbfs.toFixed(2)),
    clippedSamples,
    silentWindows,
    analyzedWindows,
    findings,
  };
}
