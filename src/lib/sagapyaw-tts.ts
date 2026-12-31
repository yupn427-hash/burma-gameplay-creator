const SAGA_REVISION = "ec87ab2f32c1139ab11f39d283e1550ffed0e1c3";
const SAGA_CDN = `https://cdn.jsdelivr.net/gh/kowinhtike/SagaPyaw@${SAGA_REVISION}`;
const MODEL_BASE = "https://huggingface.co/YeeNyunn/nara-mini-v1/resolve/main/onnx/shoon";
const MODEL_CACHE = "burma-gameplay-sagapyaw-shoon-v1";

type SagaProgress = (stage: string, completed: number, total: number) => void;

type SagaRuntime = {
  synthesize(text: string): Promise<Blob>;
  dispose(): Promise<void>;
};

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("SagaPyaw generation was cancelled.", "AbortError");
}

async function loadModelFile(name: "encoder.onnx" | "decoder.onnx" | "voice.json", signal?: AbortSignal, onProgress?: SagaProgress, index = 0): Promise<Uint8Array | Record<string, unknown>> {
  throwIfAborted(signal);
  const url = `${MODEL_BASE}/${name}`;
  const cache = typeof caches !== "undefined" ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  const cached = cache ? await cache.match(url).catch(() => undefined) : undefined;
  let bytes: ArrayBuffer;
  if (cached) {
    bytes = await cached.arrayBuffer();
    onProgress?.("cached", index + 1, 3);
  } else {
    const response = await fetch(url, { signal, mode: "cors" });
    if (!response.ok) throw new Error(`SagaPyaw ${name} download failed (HTTP ${response.status}).`);
    bytes = await response.arrayBuffer();
    throwIfAborted(signal);
    if (cache) {
      await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } })).catch(() => undefined);
    }
    onProgress?.("downloaded", index + 1, 3);
  }
  if (name === "voice.json") {
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    } catch {
      throw new Error("SagaPyaw Shoon voice metadata is invalid.");
    }
  }
  return new Uint8Array(bytes);
}

export async function createSagaPyawRuntime(signal?: AbortSignal, onProgress?: SagaProgress): Promise<SagaRuntime> {
  throwIfAborted(signal);
  onProgress?.("runtime", 0, 3);
  const ortUrl = `${SAGA_CDN}/web/vendor/ort.wasm.bundle.min.mjs`;
  const synthUrl = `${SAGA_CDN}/dist/sagapyaw.mjs`;
  const [ortModule, synthModule] = await Promise.all([
    import(/* @vite-ignore */ ortUrl) as Promise<{ default?: unknown; env: { wasm: { numThreads: number; wasmPaths: string; proxy: boolean } } }>,
    import(/* @vite-ignore */ synthUrl) as Promise<{ SagaSynthesizer: { create(ort: unknown, model: { encoder: Uint8Array; decoder: Uint8Array; metadata: Record<string, unknown> }): Promise<{ synthesizeStream(text: string, options?: { chunking?: "sentence" | "reference"; signal?: AbortSignal | undefined }): AsyncGenerator<{ samples: Float32Array }>; dispose?: () => Promise<void> | void }> }; encodeWav(samples: Float32Array, sampleRate: number): Uint8Array }>,
  ]);
  throwIfAborted(signal);
  ortModule.env.wasm.numThreads = 1;
  ortModule.env.wasm.proxy = true;
  ortModule.env.wasm.wasmPaths = `${SAGA_CDN}/web/vendor/`;
  onProgress?.("model", 0, 3);
  const encoder = await loadModelFile("encoder.onnx", signal, onProgress, 0);
  const decoder = await loadModelFile("decoder.onnx", signal, onProgress, 1);
  const metadata = await loadModelFile("voice.json", signal, onProgress, 2);
  throwIfAborted(signal);
  const synth = await synthModule.SagaSynthesizer.create(ortModule, {
    encoder: encoder as Uint8Array,
    decoder: decoder as Uint8Array,
    metadata: metadata as Record<string, unknown>,
  });
  return {
    async synthesize(text: string): Promise<Blob> {
      throwIfAborted(signal);
      const sampleParts: Float32Array[] = [];
      let sampleCount = 0;
      for await (const chunk of synth.synthesizeStream(text, { chunking: "sentence", signal })) {
        throwIfAborted(signal);
        if (!(chunk.samples instanceof Float32Array) || chunk.samples.length === 0) continue;
        sampleParts.push(chunk.samples);
        sampleCount += chunk.samples.length;
      }
      throwIfAborted(signal);
      if (sampleCount === 0) throw new Error("SagaPyaw did not return audio samples.");
      const samples = new Float32Array(sampleCount);
      let sampleOffset = 0;
      for (const part of sampleParts) {
        samples.set(part, sampleOffset);
        sampleOffset += part.length;
      }
      const wav = synthModule.encodeWav(samples, 24_000);
      const wavBuffer = new ArrayBuffer(wav.byteLength);
      new Uint8Array(wavBuffer).set(wav);
      return new Blob([wavBuffer], { type: "audio/wav" });
    },
    async dispose(): Promise<void> {
      await synth.dispose?.();
    },
  };
}
