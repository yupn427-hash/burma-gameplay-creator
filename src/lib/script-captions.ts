export type ScriptCaptionSegment = { start: number; end: number; text: string };
export type ScriptCaptionLanguage = "my" | "en" | "mixed";

function splitSentences(script: string): string[] {
  return script
    .replace(/\r\n?/g, "\n")
    .split(/(?<=[.!?။！？])\s+|\n+/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

function countWeight(text: string, language: ScriptCaptionLanguage): number {
  const burmese = (text.match(/[\u1000-\u109F\uAA60-\uAA7F]/gu) ?? []).length;
  const english = text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  if (language === "my") return Math.max(1, burmese);
  if (language === "en") return Math.max(1, english * 5);
  return Math.max(1, burmese + english * 5);
}

function splitLongSentence(text: string, maxUnits: number): string[] {
  const words = text.split(/\s+/u).filter(Boolean);
  if (words.length > 1) {
    const result: string[] = [];
    let current = "";
    for (const word of words) {
      const next = current ? current + " " + word : word;
      if (Array.from(next).length > maxUnits && current) {
        result.push(current);
        current = word;
      } else current = next;
    }
    if (current) result.push(current);
    return result;
  }
  const characters = Array.from(text);
  const result: string[] = [];
  for (let offset = 0; offset < characters.length; offset += maxUnits) {
    result.push(characters.slice(offset, offset + maxUnits).join(""));
  }
  return result;
}

export function buildScriptCaptionSegments(
  script: string,
  durationSeconds: number,
  language: ScriptCaptionLanguage,
): ScriptCaptionSegment[] {
  const duration = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
  const cleanScript = script.trim();
  if (!cleanScript || duration <= 0) return [];

  const maxUnits = language === "en" ? 72 : 46;
  const captions = splitSentences(cleanScript).flatMap((sentence) => splitLongSentence(sentence, maxUnits));
  if (captions.length === 0 || captions.length > 600) return [];

  const gap = captions.length > 1 ? Math.min(0.16, duration / (captions.length * 5)) : 0;
  const usableDuration = Math.max(0, duration - gap * (captions.length - 1));
  const weights = captions.map((caption) => countWeight(caption, language));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = 0;

  return captions.map((text, index) => {
    const allocation = usableDuration * weights[index] / totalWeight;
    const start = cursor;
    const end = index === captions.length - 1 ? duration : Math.min(duration, start + allocation);
    cursor = Math.min(duration, end + gap);
    return { start: Number(start.toFixed(3)), end: Number(Math.max(start, end).toFixed(3)), text };
  }).filter((segment) => segment.end > segment.start);
}

export function getWavDurationSeconds(header: ArrayBuffer): number {
  if (header.byteLength < 44) throw new Error("WAV header is incomplete.");
  const view = new DataView(header);
  const riff = String.fromCharCode(...new Uint8Array(header, 0, 4));
  const wave = String.fromCharCode(...new Uint8Array(header, 8, 4));
  if (riff !== "RIFF" || wave !== "WAVE") throw new Error("The selected audio is not a RIFF/WAVE file.");
  const byteRate = view.getUint32(28, true);
  const dataBytes = view.getUint32(40, true);
  if (!byteRate || dataBytes <= 0) throw new Error("WAV duration could not be determined.");
  return dataBytes / byteRate;
}
