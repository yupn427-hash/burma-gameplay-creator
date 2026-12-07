export class BoundedBodyError extends Error {
  constructor() {
    super("Request body exceeded the configured size limit.");
    this.name = "BoundedBodyError";
  }
}

/** Read the incoming request body without buffering more than maxBytes. */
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
        await reader.cancel("Request body size limit exceeded.").catch(() => undefined);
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
      sample_rate: 24_000,
    },
    generation_config: { speech_config: [{ voice }] },
  };
}
