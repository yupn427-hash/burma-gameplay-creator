import { describe, expect, it } from "vitest";
import { encodePcm16WavFromChannels, formatScriptIntoFourSectionsLocally } from "./voiceover-local-audio";
import { getVoiceoverWaveform, processVoiceoverWav } from "./voiceover-audio-editor";

describe("voiceover-local-audio", () => {
  it("encodes mono Float32Array samples into a PCM16 WAV compatible with the WAV editor", async () => {
    const sampleRate = 24_000;
    const samples = new Float32Array(sampleRate);
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    }

    const wav = encodePcm16WavFromChannels([samples], sampleRate);
    expect(wav.type).toBe("audio/wav");

    const waveform = await getVoiceoverWaveform(wav, 16);
    expect(waveform).toHaveLength(16);

    const edited = await processVoiceoverWav(wav, {
      trimStartSeconds: 0.1,
      trimEndSeconds: 0.9,
      fadeInSeconds: 0.05,
      fadeOutSeconds: 0.05,
      gainDb: 0,
    });
    expect(edited.size).toBeGreaterThan(44);
    expect(edited.size).toBeLessThan(wav.size);
  });

  async function readHeaderView(blob: Blob): Promise<DataView> {
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob.slice(0, 44));
    });
    return new DataView(buffer);
  }

  it("resamples sample rates outside 16-48 kHz into editable WAV bounds", async () => {
    const highRate = new Float32Array(96_000).fill(0.25);
    const wavFrom96k = encodePcm16WavFromChannels([highRate, highRate], 96_000);
    const headerView = await readHeaderView(wavFrom96k);
    expect(headerView.getUint16(22, true)).toBe(2);
    expect(headerView.getUint32(24, true)).toBe(48_000);
    await expect(getVoiceoverWaveform(wavFrom96k, 8)).resolves.toHaveLength(8);

    const lowRate = new Float32Array(8_000).fill(0.25);
    const wavFrom8k = encodePcm16WavFromChannels([lowRate], 8_000);
    const lowHeaderView = await readHeaderView(wavFrom8k);
    expect(lowHeaderView.getUint32(24, true)).toBe(24_000);
    await expect(getVoiceoverWaveform(wavFrom8k, 8)).resolves.toHaveLength(8);
  });

  it("formats Burmese or English narration into four sections locally without AI", () => {
    const script = "မင်္ဂလာပါ Gaming ချစ်သူတို့ရေ။ ဒီနေ့ပွဲမှာ team fight ကို အစကနေ စောင့်ကြည့်မယ်။ ရန်သူတွေ ဝိုင်းလာတဲ့အချိန်မှာ ult ကို အချိန်ကိုက်သုံးလိုက်တယ်။ နောက်ဆုံးမှာ အနိုင်ရသွားပါပြီ။ ကြည့်ရှုပေးတဲ့အတွက် ကျေးဇူးတင်ပါတယ်။";
    const formatted = formatScriptIntoFourSectionsLocally(script);
    const sections = formatted.split(/\n\n/);
    expect(sections).toHaveLength(4);
    expect(sections.every((item) => item.trim().length > 0)).toBe(true);
  });

  it("throws when formatting fewer than four sentences locally", () => {
    expect(() => formatScriptIntoFourSectionsLocally("Only two short sentences. Not enough yet.")).toThrow(
      /four sentences/i,
    );
  });
});
