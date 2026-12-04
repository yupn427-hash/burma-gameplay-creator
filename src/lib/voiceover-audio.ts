const MAX_AUDIO_BASE64_LENGTH = 20_000_000;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Extract PCM audio from the last Gemini Interactions API model output. */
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
      if (typeof data === "string" && isValidGeminiPcmBase64(data)) return data;
    }
  }
  return null;
}

/** Gemini 3.8 Flash TTS returns headerless signed 16-bit little-endian PCM. */
export function isValidGeminiPcmBase64(value: string): boolean {
  return value.length >= 4
    && value.length <= MAX_AUDIO_BASE64_LENGTH
    && value.length % 4 === 0
    && BASE64_PATTERN.test(value);
}

/** Wrap mono 24 kHz / 16-bit PCM bytes in a standard 44-byte RIFF/WAVE header. */
export function pcmBase64ToWavBytes(base64: string): ArrayBuffer {
  if (!isValidGeminiPcmBase64(base64)) throw new Error("Invalid PCM base64 audio.");
  const binary = atob(base64);
  if (binary.length % 2 !== 0) throw new Error("PCM audio must contain complete 16-bit samples.");
  const pcm = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) pcm[index] = binary.charCodeAt(index);

  const sampleRate = 24_000;
  const channels = 1;
  const bitsPerSample = 16;
  const blockAlign = channels * bitsPerSample / 8;
  const wav = new ArrayBuffer(44 + pcm.length);
  const view = new DataView(wav);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeText(36, "data");
  view.setUint32(40, pcm.length, true);
  new Uint8Array(wav).set(pcm, 44);
  return wav;
}
