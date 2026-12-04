const MAX_AUDIO_BASE64_LENGTH = 20_000_000;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Extract the final complete WAV audio block from a unary Gemini Interactions
 * API response. Streaming responses use a different, headerless PCM format.
 */
export function extractGeminiAudioBase64(payload: unknown): string | null {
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

/** Validate base64 and the RIFF/WAVE signature before exposing a download. */
export function isValidGeminiWavBase64(value: string): boolean {
  if (value.length < 24
    || value.length > MAX_AUDIO_BASE64_LENGTH
    || value.length % 4 !== 0
    || !BASE64_PATTERN.test(value)) return false;

  try {
    const header = atob(value.slice(0, 60));
    if (header.length < 44
      || header.slice(0, 4) !== "RIFF"
      || header.slice(8, 12) !== "WAVE"
      || header.slice(12, 16) !== "fmt "
      || header.slice(36, 40) !== "data") return false;

    const headerBytes = Uint8Array.from(header, (char) => char.charCodeAt(0));
    const view = new DataView(headerBytes.buffer);
    const decodedLength = (value.length / 4) * 3 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
    const dataLength = view.getUint32(40, true);
    return view.getUint32(4, true) + 8 === decodedLength
      && dataLength > 0
      && dataLength === decodedLength - 44
      && view.getUint16(20, true) === 1
      && view.getUint16(22, true) === 1
      && view.getUint32(24, true) === 24_000
      && view.getUint16(34, true) === 16;
  } catch {
    return false;
  }
}
