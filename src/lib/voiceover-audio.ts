// 24 kHz mono PCM16 WAV is 48 KB/s; 24 MB of base64 allows about 6m15s (18 MB WAV).
const MAX_AUDIO_BASE64_LENGTH = 24_000_000;

/** Find and decode WAV audio from a Gemini GenerateContent response. */
function findGeminiAudio<T>(payload: unknown, decode: (data: string) => T | null): T | null {
  if (!payload || typeof payload !== "object" || !("candidates" in payload)) return null;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates)) return null;

  for (let candidateIndex = candidates.length - 1; candidateIndex >= 0; candidateIndex -= 1) {
    const candidate = candidates[candidateIndex];
    if (!candidate || typeof candidate !== "object" || !("content" in candidate)) continue;
    const content = (candidate as { content?: unknown }).content;
    if (!content || typeof content !== "object" || !("parts" in content)) continue;
    const parts = (content as { parts?: unknown }).parts;
    if (!Array.isArray(parts)) continue;

    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = parts[partIndex];
      if (!part || typeof part !== "object" || !("inlineData" in part)) continue;
      const inlineData = (part as { inlineData?: unknown }).inlineData;
      if (!inlineData || typeof inlineData !== "object" || !("data" in inlineData)) continue;
      const data = (inlineData as { data?: unknown }).data;
      if (typeof data !== "string") continue;
      const decoded = decode(data);
      if (decoded !== null) return decoded;
    }
  }
  return null;
}

export function extractGeminiAudioBase64(payload: unknown): string | null {
  return findGeminiAudio(payload, (data) => isValidGeminiWavBase64(data) ? data : null);
}

export function extractGeminiAudioBytes(payload: unknown, observe?: AudioExtractionObserver): Uint8Array | null {
  return findGeminiAudio(payload, (data) => decodeGeminiWavBase64(data, observe));
}

export function buildGeminiTtsRequest(text: string, voice: string, style: string) {
  return {
    contents: [{
      role: "user",
      parts: [{
        text,
        ...(style.trim() ? { speechMetadata: { style: style.trim() } } : {}),
      }],
    }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice },
        },
      },
    },
  };
}


export class BoundedBodyError extends Error {
  constructor() {
    super("Request or response body exceeded the configured size limit.");
    this.name = "BoundedBodyError";
  }
}

/** Read a stream without ever buffering more than maxBytes in memory. */
export async function readBoundedText(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error("Invalid body size limit.");
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel("Body size limit exceeded.").catch(() => undefined);
        throw new BoundedBodyError();
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join("");
  } finally {
    reader.releaseLock();
  }
}

/** Validate base64 syntax without applying a regular expression to large payloads. */
function isValidBase64(value: string): boolean {
  const length = value.length;
  if (length % 4 !== 0) return false;

  let paddingStart = length;
  if (length > 0 && value.charCodeAt(length - 1) === 61) paddingStart -= 1;
  if (paddingStart > 0 && value.charCodeAt(paddingStart - 1) === 61) paddingStart -= 1;

  if (length - paddingStart > 2) return false;

  for (let index = 0; index < paddingStart; index += 1) {
    const code = value.charCodeAt(index);
    const isUppercase = code >= 65 && code <= 90;
    const isLowercase = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;
    if (!isUppercase && !isLowercase && code !== 43 && code !== 47 && !isDigit) return false;
  }

  for (let index = paddingStart; index < length; index += 1) {
    if (value.charCodeAt(index) !== 61) return false;
  }

  return true;
}

/** Decode and validate a bounded base64-encoded PCM WAV. */
export type AudioExtractionStage = {
  stage: "base64-validation" | "base64-decode" | "wav-validation";
  durationMs: number;
  valid: boolean;
  base64Length: number;
  audioBytes?: number;
};

type AudioExtractionObserver = (measurement: AudioExtractionStage) => void;

/** Decode and validate a bounded base64-encoded PCM WAV, reporting elapsed stage timings. */
function decodeGeminiWavBase64(
  value: string,
  observe?: AudioExtractionObserver,
): Uint8Array | null {
  const base64Length = typeof value === "string" ? value.length : 0;
  const validationStartedAt = performance.now();
  const base64Valid = typeof value === "string"
    && value.length >= 24
    && value.length <= MAX_AUDIO_BASE64_LENGTH
    && isValidBase64(value);
  observe?.({
    stage: "base64-validation",
    durationMs: performance.now() - validationStartedAt,
    valid: base64Valid,
    base64Length,
  });
  if (!base64Valid) return null;

  let bytes: Uint8Array;
  const decodeStartedAt = performance.now();
  try {
    const binary = atob(value);
    // A plain loop is ~30x faster than Uint8Array.from with a callback on
    // multi-megabyte audio (measured 2.7s vs 80ms for a five-minute WAV),
    // which matters for Worker CPU limits and test timeouts.
    bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
  } catch {
    observe?.({
      stage: "base64-decode",
      durationMs: performance.now() - decodeStartedAt,
      valid: false,
      base64Length,
    });
    return null;
  }
  observe?.({
    stage: "base64-decode",
    durationMs: performance.now() - decodeStartedAt,
    valid: true,
    base64Length,
    audioBytes: bytes.byteLength,
  });

  const wavStartedAt = performance.now();
  const finish = (valid: boolean): Uint8Array | null => {
    observe?.({
      stage: "wav-validation",
      durationMs: performance.now() - wavStartedAt,
      valid,
      base64Length,
      audioBytes: bytes.byteLength,
    });
    return valid ? bytes : null;
  };

  try {
    if (bytes.length < 44) return finish(false);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readFourCC = (offset: number) => String.fromCharCode(
      bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3],
    );
    if (readFourCC(0) !== "RIFF" || readFourCC(8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) return finish(false);

    let offset = 12;
    let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | undefined;
    let dataBytes = 0;
    while (offset + 8 <= bytes.length) {
      const chunkId = readFourCC(offset);
      const chunkSize = view.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      const chunkEnd = chunkStart + chunkSize;
      if (chunkEnd > bytes.length) return finish(false);

      if (chunkId === "fmt ") {
        if (chunkSize < 16 || format) return finish(false);
        const audioFormat = view.getUint16(chunkStart, true);
        if (audioFormat !== 1) return finish(false);
        format = {
          channels: view.getUint16(chunkStart + 2, true),
          sampleRate: view.getUint32(chunkStart + 4, true),
          byteRate: view.getUint32(chunkStart + 8, true),
          blockAlign: view.getUint16(chunkStart + 12, true),
          bitsPerSample: view.getUint16(chunkStart + 14, true),
        };
      } else if (chunkId === "data") {
        if (chunkSize === 0) return finish(false);
        dataBytes += chunkSize;
      }

      offset = chunkEnd + (chunkSize & 1);
      if (offset > bytes.length) return finish(false);
    }
    if (offset !== bytes.length || !format || dataBytes === 0) return finish(false);
    const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
    return finish(
      (channels === 1 || channels === 2)
      && sampleRate >= 16_000 && sampleRate <= 48_000
      && bitsPerSample === 16
      && blockAlign === channels * 2
      && byteRate === sampleRate * blockAlign
      && dataBytes % blockAlign === 0,
    );
  } catch {
    return finish(false);
  }
}

export function isValidGeminiWavBase64(value: string): boolean {
  return decodeGeminiWavBase64(value) !== null;
}
