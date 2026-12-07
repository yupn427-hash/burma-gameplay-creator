const MAX_AUDIO_BASE64_LENGTH = 24_000_000;
const PCM_SAMPLE_RATE = 24_000;
const PCM_CHANNELS = 1;
const PCM_BITS_PER_SAMPLE = 16;

export class BoundedBodyError extends Error {
  constructor() {
    super("Request or response body exceeded the configured size limit.");
    this.name = "BoundedBodyError";
  }
}

/** Read a stream without buffering more than maxBytes in memory. */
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

function isValidBase64(value: string): boolean {
  if (value.length === 0 || value.length % 4 !== 0) return false;
  let paddingStart = value.length;
  if (value.endsWith("=")) paddingStart -= 1;
  if (paddingStart > 0 && value.charCodeAt(paddingStart - 1) === 61) paddingStart -= 1;
  if (value.length - paddingStart > 2) return false;
  for (let index = 0; index < paddingStart; index += 1) {
    const code = value.charCodeAt(index);
    const valid = (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
      || (code >= 48 && code <= 57) || code === 43 || code === 47;
    if (!valid) return false;
  }
  for (let index = paddingStart; index < value.length; index += 1) {
    if (value.charCodeAt(index) !== 61) return false;
  }
  return true;
}

function findGeminiPcmBase64(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || !("steps" in payload)) return null;
  const steps = (payload as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return null;
  for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
    const step = steps[stepIndex];
    if (!step || typeof step !== "object" || !("type" in step)
      || step.type !== "model_output" || !("content" in step)) continue;
    const content = (step as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (let partIndex = content.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = content[partIndex];
      if (!part || typeof part !== "object" || !("type" in part)
        || part.type !== "audio" || !("data" in part)) continue;
      const data = (part as { data?: unknown }).data;
      if (typeof data === "string" && data.length <= MAX_AUDIO_BASE64_LENGTH && isValidBase64(data)) {
        return data;
      }
    }
  }
  return null;
}

/** Decode Gemini's headerless LINEAR16/audio-l16 base64 payload. */
export function extractGeminiPcmBytes(payload: unknown): Uint8Array | null {
  const encoded = findGeminiPcmBase64(payload);
  if (!encoded) return null;
  try {
    const binary = atob(encoded);
    if (binary.length < 2 || binary.length % 2 !== 0) return null;
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    if (bytes.length >= 12) {
      const signature = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      if (signature === "RIFF") return null;
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Wrap raw mono 24 kHz signed 16-bit little-endian PCM in a standard WAV container. */
export function wrapPcm16MonoWav(pcm: Uint8Array): Uint8Array {
  if (pcm.byteLength < 2 || pcm.byteLength % 2 !== 0) {
    throw new Error("Gemini returned invalid LINEAR16 PCM audio.");
  }
  if (pcm.byteLength > 0xffff_ffff - 36) {
    throw new Error("Gemini PCM audio is too large for a WAV container.");
  }
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);
  const writeFourCC = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };
  writeFourCC(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeFourCC(8, "WAVE");
  writeFourCC(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, PCM_CHANNELS, true);
  view.setUint32(24, PCM_SAMPLE_RATE, true);
  view.setUint32(28, PCM_SAMPLE_RATE * PCM_CHANNELS * (PCM_BITS_PER_SAMPLE / 8), true);
  view.setUint16(32, PCM_CHANNELS * (PCM_BITS_PER_SAMPLE / 8), true);
  view.setUint16(34, PCM_BITS_PER_SAMPLE, true);
  writeFourCC(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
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
    response_format: {
      type: "audio",
      mime_type: "audio/l16",
      sample_rate: PCM_SAMPLE_RATE,
    },
    generation_config: { speech_config: [{ voice }] },
  };
}
