import { describe, expect, it } from "vitest";
import { addVoiceoverPauseMarkers, getVoiceoverPauseAfterMs, locateVoiceoverChunkParagraph, mergeVoiceoverWavSegments, splitVoiceoverText } from "./voiceover-chunking";

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("Could not read the merged test WAV."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the merged test WAV."));
    reader.readAsArrayBuffer(blob);
  });
}

function makeWav(seconds: number, sampleRate = 24_000, channels = 1): Blob {
  const blockAlign = channels * 2;
  const dataBytes = seconds * sampleRate * blockAlign;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Blob([header, new Uint8Array(dataBytes)], { type: "audio/wav" });
}

describe("voice-over TTS chunking", () => {
  it("adds documented pause markers between clauses without changing trailing punctuation", () => {
    expect(addVoiceoverPauseMarkers("Ready? Next round starts now!"))
      .toBe("Ready?<long pause> Next round starts now!");
    expect(addVoiceoverPauseMarkers("ဒီနေရာမှာ၊ နောက်တစ်နေရာမှာ။"))
      .toBe("ဒီနေရာမှာ၊<short pause> နောက်တစ်နေရာမှာ။");
    expect(addVoiceoverPauseMarkers("Version 2.5 is ready."))
      .toBe("Version 2.5 is ready.");
    expect(addVoiceoverPauseMarkers("No trailing pause.")).toBe("No trailing pause.");
  });


  it("maps ordered trimmed chunks to their original paragraphs, including cached chunks", () => {
    const script = "Opening paragraph explains the first point.\n\nSecond paragraph explains the next point.";
    const first = locateVoiceoverChunkParagraph(script, "Opening paragraph explains the first point.");
    const second = locateVoiceoverChunkParagraph(
      script,
      "Second paragraph explains the next point.",
      first.nextSearchOffset,
      first.paragraphIndex,
    );
    expect(first.paragraphIndex).toBe(0);
    expect(second.paragraphIndex).toBe(1);
    expect(second.nextSearchOffset).toBeGreaterThan(first.nextSearchOffset);
  });


  it.each(["my", "en", "mixed"] as const)("splits %s narration into ordered chunks no longer than 60 seconds", (language) => {
    const sentence = language === "en"
      ? "This is a detailed gameplay narration sentence with useful explanation and clear pacing. "
      : language === "my"
        ? "ဒီ Gameplay မှာ အရေးကြီးတဲ့ ဆုံးဖြတ်ချက်တွေကို တစ်ဆင့်ချင်း ရှင်းပြသွားပါမယ်။ "
        : "ဒီ Gameplay မှာ map control ကို သေချာကြည့်ပြီး အချိန်ကိုက် ဆုံးဖြတ်ချက်ချပါမယ်။ ";
    const chunks = splitVoiceoverText(sentence.repeat(18), language);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, index) => index));
    expect(chunks.every((chunk) => chunk.text.length > 0 && chunk.estimatedSeconds <= 60)).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join(" ")).toContain(sentence.trim().slice(0, 20));
  });

  it("returns no chunks for blank scripts and rejects invalid duration settings", () => {
    expect(splitVoiceoverText("  ", "en")).toEqual([]);
    expect(() => splitVoiceoverText("text", "en", 70, 60)).toThrow(/duration settings/);
  });
});

describe("browser-side PCM WAV merge", () => {
  it("chooses natural pause lengths from Burmese and English punctuation", () => {
    expect(getVoiceoverPauseAfterMs("အရေးကြီးပါတယ်။")).toBe(260);
    expect(getVoiceoverPauseAfterMs("Are you ready?")).toBe(260);
    expect(getVoiceoverPauseAfterMs("ဒီနေရာမှာ၊")).toBe(150);
    expect(getVoiceoverPauseAfterMs("For example,")).toBe(150);
    expect(getVoiceoverPauseAfterMs("unfinished sentence")).toBe(0);
    expect(getVoiceoverPauseAfterMs("   ")).toBe(0);
  });

  it("inserts silence after punctuation boundaries without changing the source segments", async () => {
    const first = makeWav(1);
    const second = makeWav(1);
    const merged = await mergeVoiceoverWavSegments([first, second], 24_000_000, [250, 0]);
    const dataBytes = new DataView(await readBlobArrayBuffer(merged)).getUint32(40, true);
    expect(dataBytes).toBe(2 * 24_000 * 2 + 6_000 * 2);
    expect(first.size).toBe(44 + 24_000 * 2);
    expect(second.size).toBe(44 + 24_000 * 2);
  });

  it("rejects invalid pause timing instead of corrupting the WAV", async () => {
    await expect(mergeVoiceoverWavSegments([makeWav(1), makeWav(1)], 24_000_000, [260]))
      .rejects.toThrow(/one value per WAV segment/);
    await expect(mergeVoiceoverWavSegments([makeWav(1), makeWav(1)], 24_000_000, [1_001, 0]))
      .rejects.toThrow(/between 0 and 1,000/);
  });


  it("merges sequential mono WAV segments into one valid WAV", async () => {
    const merged = await mergeVoiceoverWavSegments([makeWav(30), makeWav(15)]);
    expect(merged.type).toBe("audio/wav");
    expect(merged.size).toBe(44 + 45 * 24_000 * 2);
    const bytes = new Uint8Array(await readBlobArrayBuffer(merged));
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("RIFF");
    expect(view.getUint32(40, true)).toBe(45 * 24_000 * 2);
  });

  it("preserves stereo PCM and rejects mismatched formats", async () => {
    const stereo = await mergeVoiceoverWavSegments([makeWav(1, 24_000, 2), makeWav(1, 24_000, 2)]);
    expect(new DataView(await readBlobArrayBuffer(stereo)).getUint16(22, true)).toBe(2);
    await expect(mergeVoiceoverWavSegments([makeWav(1), makeWav(1, 48_000)])).rejects.toThrow(/different PCM formats/);
  });

  it("rejects missing segments and oversized merged WAV output", async () => {
    await expect(mergeVoiceoverWavSegments([])).rejects.toThrow(/no completed/);
    await expect(mergeVoiceoverWavSegments([makeWav(2)], 100)).rejects.toThrow(/24 MB/);
  });
});
