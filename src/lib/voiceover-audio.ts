const MAX_AUDIO_BASE64_LENGTH = 16_000_000;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Extract the complete WAV audio block from a Gemini GenerateContent response.
 */
export function extractGeminiAudioBase64(payload: unknown): string | null {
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
      if (typeof data === "string" && isValidGeminiWavBase64(data)) return data;
    }
  }
  return null;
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

/** Validate a bounded base64-encoded PCM WAV, parsing RIFF chunks rather than assuming fixed offsets. */
export function isValidGeminiWavBase64(value: string): boolean {
  if (value.length < 24
    || value.length > MAX_AUDIO_BASE64_LENGTH
    || value.length % 4 !== 0
    || !BASE64_PATTERN.test(value)) return false;

  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    if (bytes.length < 44) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readFourCC = (offset: number) => String.fromCharCode(
      bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3],
    );
    if (readFourCC(0) !== "RIFF" || readFourCC(8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) return false;

    let offset = 12;
    let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | undefined;
    let dataBytes = 0;
    while (offset + 8 <= bytes.length) {
      const chunkId = readFourCC(offset);
      const chunkSize = view.getUint32(offset + 4, true);
      const chunkStart = offset + 8;
      const chunkEnd = chunkStart + chunkSize;
      if (chunkEnd > bytes.length) return false;

      if (chunkId === "fmt ") {
        if (chunkSize < 16 || format) return false;
        const audioFormat = view.getUint16(chunkStart, true);
        if (audioFormat !== 1) return false; // PCM only; reject compressed/ambiguous formats.
        format = {
          channels: view.getUint16(chunkStart + 2, true),
          sampleRate: view.getUint32(chunkStart + 4, true),
          byteRate: view.getUint32(chunkStart + 8, true),
          blockAlign: view.getUint16(chunkStart + 12, true),
          bitsPerSample: view.getUint16(chunkStart + 14, true),
        };
      } else if (chunkId === "data") {
        if (chunkSize === 0) return false;
        dataBytes += chunkSize;
      }

      offset = chunkEnd + (chunkSize & 1);
      if (offset > bytes.length) return false;
    }
    if (offset !== bytes.length || !format || dataBytes === 0) return false;
    const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
    return (channels === 1 || channels === 2)
      && sampleRate >= 16_000 && sampleRate <= 48_000
      && bitsPerSample === 16
      && blockAlign === channels * 2
      && byteRate === sampleRate * blockAlign
      && dataBytes % blockAlign === 0;
  } catch {
    return false;
  }
}
