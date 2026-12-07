const MAX_PCM_BASE64_LENGTH = 40_000_000;
export const MAX_VOICEOVER_WAV_BYTES = 24_000_000;
const PCM_SAMPLE_RATE = 24_000;
const PCM_CHANNELS = 1;
const PCM_BITS_PER_SAMPLE = 16;

export function assertVoiceoverWavPartsWithinLimit(wavParts: readonly Blob[]): void {
  let totalPcmBytes = 0;
  for (const [index, part] of wavParts.entries()) {
    if (part.type !== "audio/wav" || part.size < 46) {
      throw new Error(`Voice-over audio part ${index + 1} is not a valid WAV file.`);
    }
    const pcmBytes = part.size - 44;
    if (!Number.isSafeInteger(pcmBytes) || pcmBytes < 2 || pcmBytes % 2 !== 0) {
      throw new Error(`Voice-over audio part ${index + 1} contains invalid PCM data.`);
    }
    totalPcmBytes += pcmBytes;
    if (!Number.isSafeInteger(totalPcmBytes) || totalPcmBytes > MAX_VOICEOVER_WAV_BYTES) {
      throw new Error("The combined WAV exceeds the 24 MB local processing limit. Generation stopped before requesting the next Gemini audio part.");
    }
  }
}

function isBase64(value: string): boolean {
  if (!value || value.length % 4 !== 0 || value.length > MAX_PCM_BASE64_LENGTH) return false;
  const paddingIndex = value.indexOf("=");
  const dataLength = paddingIndex < 0 ? value.length : paddingIndex;
  if (paddingIndex >= 0 && (!/^={1,2}$/.test(value.slice(paddingIndex)) || value.length - paddingIndex > 2)) return false;
  for (let index = 0; index < dataLength; index += 1) {
    const code = value.charCodeAt(index);
    if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122)
      || (code >= 48 && code <= 57) || code === 43 || code === 47)) return false;
  }
  return true;
}

export function extractGeminiPcmBytes(payload: unknown): Uint8Array {
  if (!payload || typeof payload !== "object" || !("steps" in payload)) {
    throw new Error("Gemini returned an invalid PCM response.");
  }
  const steps = (payload as { steps?: unknown }).steps;
  if (!Array.isArray(steps) || steps.length === 0) throw new Error("Gemini returned no audio steps.");

  let encoded: string | null = null;
  for (let stepIndex = steps.length - 1; stepIndex >= 0 && encoded === null; stepIndex -= 1) {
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
      if (typeof data === "string" && isBase64(data)) {
        encoded = data;
        break;
      }
    }
  }
  if (!encoded) throw new Error("Gemini did not return valid LINEAR16 PCM Base64 audio.");

  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    throw new Error("Gemini PCM Base64 could not be decoded.");
  }
  if (binary.length < 2 || binary.length % 2 !== 0) {
    throw new Error("Gemini returned an incomplete 16-bit PCM audio buffer.");
  }
  const pcm = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) pcm[index] = binary.charCodeAt(index);
  return pcm;
}

export function wrapGeminiPcmAsWav(pcm: Uint8Array): Blob {
  if (pcm.byteLength < 2 || pcm.byteLength % 2 !== 0) {
    throw new Error("The PCM data must contain complete 16-bit samples.");
  }
  if (pcm.byteLength > 0xffff_ffff - 36) {
    throw new Error("The PCM audio is too large for a WAV file.");
  }
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeFourCC = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  const blockAlign = PCM_CHANNELS * (PCM_BITS_PER_SAMPLE / 8);
  writeFourCC(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeFourCC(8, "WAVE");
  writeFourCC(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, PCM_CHANNELS, true);
  view.setUint32(24, PCM_SAMPLE_RATE, true);
  view.setUint32(28, PCM_SAMPLE_RATE * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, PCM_BITS_PER_SAMPLE, true);
  writeFourCC(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  const pcmCopy = new Uint8Array(pcm.byteLength);
  pcmCopy.set(pcm);
  return new Blob([header, pcmCopy.buffer], { type: "audio/wav" });
}

export function wrapGeminiResponseAsWav(payload: unknown): Blob {
  return wrapGeminiPcmAsWav(extractGeminiPcmBytes(payload));
}

export function splitVoiceoverScriptIntoThreeParts(script: string): [string, string, string] {
  const source = script.trim();
  if (source.length < 3) throw new Error("The script is too short to split into three audio parts.");

  const candidates: number[] = [];
  const boundaryPattern = /[။!?…][”’"')\]]*\s+|\n+/gu;
  for (const match of source.matchAll(boundaryPattern)) {
    const boundary = (match.index ?? 0) + match[0].length;
    if (boundary > 0 && boundary < source.length) candidates.push(boundary);
  }
  if (candidates.length < 2) {
    const whitespacePattern = /\s+/gu;
    for (const match of source.matchAll(whitespacePattern)) {
      const boundary = (match.index ?? 0) + match[0].length;
      if (boundary > 0 && boundary < source.length) candidates.push(boundary);
    }
  }
  if (candidates.length < 2) throw new Error("The script needs at least two safe sentence or word boundaries.");

  const firstTarget = source.length / 3;
  const first = candidates.reduce((best, point) =>
    Math.abs(point - firstTarget) < Math.abs(best - firstTarget) ? point : best, candidates[0]);
  const remaining = candidates.filter((point) => point > first && point < source.length);
  if (remaining.length === 0) throw new Error("The script could not be divided into three complete parts.");
  const secondTarget = source.length * 2 / 3;
  const second = remaining.reduce((best, point) =>
    Math.abs(point - secondTarget) < Math.abs(best - secondTarget) ? point : best, remaining[0]);
  const parts = [
    source.slice(0, first).trim(),
    source.slice(first, second).trim(),
    source.slice(second).trim(),
  ];
  if (parts.some((part) => part.length === 0)) {
    throw new Error("The script could not be divided into three non-empty parts.");
  }
  if (parts.join("").replace(/\s+/g, "") !== source.replace(/\s+/g, "")) {
    throw new Error("The three-part split did not preserve the complete original script.");
  }
  return parts as [string, string, string];
}

export function waitForVoiceoverDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
