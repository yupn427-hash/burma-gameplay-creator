// 24 kHz mono PCM16 WAV is 48 KB/s; 24 MB of base64 allows about 6m15s (18 MB WAV).
const MAX_AUDIO_BASE64_LENGTH = 24_000_000;

/**
 * Find the final complete WAV audio block in a unary Gemini Interactions response.
 * Streaming responses use a different, headerless PCM format.
 */
function findGeminiAudioBase64(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("steps" in payload)) return null;
  const steps = (payload as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return null;

  for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
    const step = steps[stepIndex];
    if (!step || typeof step !== "object" || !("type" in step) || step.type !== "model_output" || !("content" in step)) continue;
    const content = (step as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (let partIndex = content.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = content[partIndex];
      if (!part || typeof part !== "object" || !("type" in part) || part.type !== "audio" || !("data" in part)) continue;
      const data = (part as { data?: unknown }).data;
      if (typeof data === "string" && isValidGeminiWavBase64(data)) return data;
    }
  }
  return null;
}

export function extractGeminiAudioBase64(payload: unknown): string | null {
  const data = findGeminiAudioBase64(payload);
  return data && isValidGeminiWavBase64(data) ? data : null;
}

export function extractGeminiAudioBytes(payload: unknown): Uint8Array | null {
  if (!payload || typeof payload !== "object" || !("steps" in payload)) return null;
  const steps = (payload as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return null;

  for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
    const step = steps[stepIndex];
    if (!step || typeof step !== "object" || !("type" in step) || step.type !== "model_output" || !("content" in step)) continue;
    const content = (step as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (let partIndex = content.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = content[partIndex];
      if (!part || typeof part !== "object" || !("type" in part) || part.type !== "audio" || !("data" in part)) continue;
      const data = (part as { data?: unknown }).data;
      if (typeof data !== "string") continue;
      const bytes = decodeGeminiWavBase64(data);
      if (bytes) return bytes;
    }
  }
  return null;
}

export function buildGeminiTtsRequest(text: string, voice: string, style: string) {
  return {
    model: "gemini-3.8-flash-tts",
    input: [{
      type: "user_input",
      content: [{
        type: "text",
        text,
        annotations: [{ type: "speech_metadata", style }],
      }],
    }],
    response_format: { type: "audio", mime_type: "audio/wav" },
    generation_config: { speech_config: [{ voice }] },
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
function decodeGeminiWavBase64(value: string): Uint8Array | null {
  if (typeof value !== "string"
    || value.length < 24
    || value.length > MAX_AUDIO_BASE64_LENGTH
    || !isValidBase64(value)) return null;

  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    if (bytes.length < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readFourCC = (offset: number) => String.fromCharCode(
      bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3],
    );
    if (readFourCC(0) !== "RIFF" || readFourCC(8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) return null;

    let offset = 12;
    let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | undefined;
    let dataBytes = 0;
    while (offset + 8 <= bytes.length) {
      const chunkId = readFourCC(offset);
      const chunkSize = view.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      const chunkEnd = chunkStart + chunkSize;
      if (chunkEnd > bytes.length) return null;

      if (chunkId === "fmt ") {
        if (chunkSize < 16 || format) return null;
        const audioFormat = view.getUint16(chunkStart, true);
        if (audioFormat !== 1) return null; // PCM only; reject compressed/ambiguous formats.
        format = {
          channels: view.getUint16(chunkStart + 2, true),
          sampleRate: view.getUint32(chunkStart + 4, true),
          byteRate: view.getUint32(chunkStart + 8, true),
          blockAlign: view.getUint16(chunkStart + 12, true),
          bitsPerSample: view.getUint16(chunkStart + 14, true),
        };
      } else if (chunkId === "data") {
        if (chunkSize === 0) return null;
        dataBytes += chunkSize;
      }

      offset = chunkEnd + (chunkSize & 1);
      if (offset > bytes.length) return null;
    }
    if (offset !== bytes.length || !format || dataBytes === 0) return null;
    const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
    return (channels === 1 || channels === 2)
      && sampleRate >= 16_000 && sampleRate <= 48_000
      && bitsPerSample === 16
      && blockAlign === channels * 2
      && byteRate === sampleRate * blockAlign
      && dataBytes % blockAlign === 0 ? bytes : null;
  } catch {
    return null;
  }
}

export function isValidGeminiWavBase64(value: string): boolean {
  return decodeGeminiWavBase64(value) !== null;
}
