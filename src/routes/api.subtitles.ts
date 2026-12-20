import { createFileRoute } from "@tanstack/react-router";
import { askJson } from "@/lib/ai.server";
import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "@/lib/ai-rate-limit";

type WorkersAiBinding = {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
};

type RuntimeEnv = {
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  AI?: WorkersAiBinding;
  TIKTOK_SESSIONS?: AiRateLimitStore;
};
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: RuntimeEnv } } };
type Segment = { start: number; end: number; text: string };
type TargetLanguage = "none" | "my" | "en";

const translationSchema = {
  type: "object",
  properties: { translations: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 60 } },
  required: ["translations"],
  additionalProperties: false,
};

const geminiAudioSchema = {
  type: "object",
  properties: {
    sourceText: { type: "string" },
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start: { type: "number" },
          end: { type: "number" },
          text: { type: "string" },
        },
        required: ["start", "end", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["segments"],
  additionalProperties: false,
};

export function normalizeApiKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/^Bearer\s+/i, "").trim();
  return value;
}

function pickNonEmptyString(...values: Array<unknown>): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

async function resolveSubtitlesRuntimeEnv(request: Request): Promise<RuntimeEnv> {
  const requestEnv = (request as RuntimeRequest).runtime?.cloudflare?.env;
  let workerModuleEnv: RuntimeEnv | undefined;
  const isNodeRuntime = typeof process !== "undefined" && Boolean(process.versions?.node);
  if (!requestEnv && !isNodeRuntime) {
    try {
      const workersModule = "cloudflare:workers";
      const runtime = (await import(/* @vite-ignore */ workersModule)) as { env?: RuntimeEnv };
      workerModuleEnv = runtime.env;
    } catch {
      workerModuleEnv = undefined;
    }
  }
  const localEnv = typeof process !== "undefined" ? process.env : {};
  return {
    GROQ_API_KEY: normalizeApiKey(pickNonEmptyString(requestEnv?.GROQ_API_KEY, workerModuleEnv?.GROQ_API_KEY, localEnv["GROQ_API_KEY"])),
    GEMINI_API_KEY: normalizeApiKey(pickNonEmptyString(requestEnv?.GEMINI_API_KEY, workerModuleEnv?.GEMINI_API_KEY, localEnv["GEMINI_API_KEY"])),
    GEMINI_API_KEY_BACKUP: normalizeApiKey(pickNonEmptyString(requestEnv?.GEMINI_API_KEY_BACKUP, workerModuleEnv?.GEMINI_API_KEY_BACKUP, localEnv["GEMINI_API_KEY_BACKUP"])),
    GEMINI_MODEL_FAST: pickNonEmptyString(requestEnv?.GEMINI_MODEL_FAST, workerModuleEnv?.GEMINI_MODEL_FAST, localEnv["GEMINI_MODEL_FAST"]),
    GEMINI_MODEL: pickNonEmptyString(requestEnv?.GEMINI_MODEL, workerModuleEnv?.GEMINI_MODEL, localEnv["GEMINI_MODEL"]),
    OPENAI_API_KEY: normalizeApiKey(pickNonEmptyString(requestEnv?.OPENAI_API_KEY, workerModuleEnv?.OPENAI_API_KEY, localEnv["OPENAI_API_KEY"])),
    OPENROUTER_API_KEY: normalizeApiKey(pickNonEmptyString(requestEnv?.OPENROUTER_API_KEY, workerModuleEnv?.OPENROUTER_API_KEY, localEnv["OPENROUTER_API_KEY"])),
    AI: requestEnv?.AI ?? workerModuleEnv?.AI,
    TIKTOK_SESSIONS: requestEnv?.TIKTOK_SESSIONS ?? workerModuleEnv?.TIKTOK_SESSIONS,
  };
}

function redactSecretText(value: string): string {
  return value
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[hidden-key]")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [hidden]")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
}

function parseGoogleErrorDetail(detail: string): { reason: string; message: string } {
  try {
    const parsed = JSON.parse(detail) as {
      error?: {
        status?: string;
        message?: string;
        details?: Array<{ reason?: string }>;
      };
    };
    const reason =
      parsed.error?.details?.find((item) => typeof item.reason === "string")?.reason ||
      parsed.error?.status ||
      "";
    const message = typeof parsed.error?.message === "string" ? parsed.error.message : "";
    return {
      reason: redactSecretText(reason).slice(0, 60),
      message: redactSecretText(message).slice(0, 200),
    };
  } catch {
    return {
      reason: detail.includes("API_KEY_INVALID") ? "API_KEY_INVALID" : "",
      message: redactSecretText(detail).slice(0, 200),
    };
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function normalizeAndOffsetSegments(
  rawSegments: Array<{ start?: number; end?: number; text?: string }>,
  offsetSeconds: number,
): Segment[] {
  const safeOffset = Number.isFinite(offsetSeconds) && offsetSeconds > 0 ? offsetSeconds : 0;
  return rawSegments
    .filter((s) => typeof s.start === "number" && typeof s.end === "number" && typeof s.text === "string" && s.text.trim())
    .slice(0, 600)
    .map((s) => {
      const start = Math.max(0, Number(s.start));
      const end = Math.max(start + 0.2, Number(s.end));
      return {
        start: Number((safeOffset + start).toFixed(2)),
        end: Number((safeOffset + end).toFixed(2)),
        text: s.text!.trim(),
      };
    });
}

function parseVttTimestampToSeconds(value: string): number {
  const cleaned = value.trim().replace(",", ".");
  const parts = cleaned.split(":").map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return (parts[0]! * 3600) + (parts[1]! * 60) + parts[2]!;
  if (parts.length === 2) return (parts[0]! * 60) + parts[1]!;
  return parts[0] ?? 0;
}

function parseVttSegments(vtt: string, offsetSeconds: number): Segment[] {
  const cues: Array<{ start: number; end: number; text: string }> = [];
  const blocks = vtt.replace(/\r\n/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const arrowIndex = lines.findIndex((line) => line.includes("-->"));
    if (arrowIndex === -1) continue;
    const timingLine = lines[arrowIndex]!;
    const [rawStart, rawEnd] = timingLine.split("-->").map((part) => part.trim().split(/\s+/)[0] ?? "");
    const text = lines.slice(arrowIndex + 1).join(" ").trim();
    if (!rawStart || !rawEnd || !text) continue;
    cues.push({
      start: parseVttTimestampToSeconds(rawStart),
      end: parseVttTimestampToSeconds(rawEnd),
      text,
    });
  }
  return normalizeAndOffsetSegments(cues, offsetSeconds);
}

const CLOUDFLARE_TRANSLATION_MODELS = [
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/zai-org/glm-4.7-flash",
] as const;

async function translateBatchWithCloudflareAi(
  ai: WorkersAiBinding,
  prompt: string,
  expectedLength: number,
  targetLanguage: Exclude<TargetLanguage, "none">,
): Promise<string[]> {
  let lastError: Error | null = null;
  const systemMessage = [
    `You are a subtitle translator for ${targetLanguage === "my" ? "natural, concise Burmese" : "natural, concise English"}.`,
    `Return ONLY valid JSON matching: ${JSON.stringify(translationSchema)}.`,
    "Do not use markdown fences or add extra keys.",
  ].join(" ");

  for (const model of CLOUDFLARE_TRANSLATION_MODELS) {
    try {
      const result = await ai.run(model, {
        messages: [
          { role: "system", content: systemMessage },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      }) as {
        response?: string | { translations?: string[] };
        result?: { response?: string | { translations?: string[] } };
      };
      const rawResponse = result.response ?? result.result?.response;
      const parsed = (
        typeof rawResponse === "string"
          ? JSON.parse(rawResponse.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim())
          : rawResponse
      ) as { translations?: unknown } | undefined;
      if (
        Array.isArray(parsed?.translations) &&
        parsed.translations.length === expectedLength &&
        parsed.translations.every((item) => typeof item === "string")
      ) {
        return parsed.translations as string[];
      }
      lastError = new Error("ဘာသာပြန်စာကြောင်းအရေအတွက် မကိုက်ညီပါ။ ပြန်ကြိုးစားပါ။");
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("ဘာသာပြန်ရာတွင် အမှားဖြစ်နေပါတယ်။");
    }
  }

  throw lastError ?? new Error("ဘာသာပြန်ရာတွင် အမှားဖြစ်နေပါတယ်။");
}

async function translateSegments(
  segments: Segment[],
  targetLanguage: Exclude<TargetLanguage, "none">,
  signal: AbortSignal,
  runtimeEnv: RuntimeEnv,
  geminiKeys: string[] = [],
  geminiModel = "gemini-3.5-flash-lite",
  options?: { preferCloudflareAi?: boolean },
): Promise<Segment[]> {
  if (segments.length === 0) return segments;
  const translatedLines: string[] = [];

  for (let offset = 0; offset < segments.length; offset += 60) {
    const batch = segments.slice(offset, offset + 60);
    const prompt = `Translate these timed subtitle lines into ${targetLanguage === "my" ? "natural, concise Burmese" : "natural, concise English"}. Keep meaning, names, game terms and line order. Do not add explanations. Return exactly one translated string for each numbered line.\n\n${batch.map((s, i) => `${i + 1}. ${s.text}`).join("\n")}`;

    let batchTranslations: string[] | null = null;
    let lastTranslationError: Error | null = null;

    if (options?.preferCloudflareAi && runtimeEnv.AI) {
      batchTranslations = await translateBatchWithCloudflareAi(runtimeEnv.AI, prompt, batch.length, targetLanguage);
    } else {
      try {
        const translated = await askJson<{ translations: string[] }>(
          prompt,
          "subtitle-translation",
          translationSchema,
          { language: targetLanguage, signal, cacheTtlSeconds: 0, runtimeEnv, skipAppRateLimits: true },
        );
        if (translated.translations.length === batch.length) {
          batchTranslations = translated.translations;
        }
      } catch (askError) {
        lastTranslationError = askError instanceof Error ? askError : new Error("ဘာသာပြန်ရာတွင် အမှားဖြစ်နေပါတယ်။");
      }

      if (!batchTranslations && geminiKeys.length > 0) {
        for (const apiKey of geminiKeys) {
          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`,
            {
              method: "POST",
              signal,
              headers: {
                "Content-Type": "application/json",
                "User-Agent": "aistudio-build",
                "x-goog-api-key": apiKey,
              },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: {
                  responseMimeType: "application/json",
                  responseJsonSchema: translationSchema,
                },
              }),
            },
          );
          if (!response.ok) {
            const detail = (await response.text().catch(() => "")).slice(0, 400);
            const parsedDetail = parseGoogleErrorDetail(detail);
            lastTranslationError = new Error(
              response.status === 429
                ? "Gemini Free Tier limit ပြည့်နေပါတယ်။ ခဏနားပြီး ပြန်စမ်းပါ။"
                : response.status === 401 || response.status === 403 || parsedDetail.reason === "API_KEY_INVALID"
                  ? `GEMINI_API_KEY မမှန်ကန်ပါ (${parsedDetail.reason || `HTTP ${response.status}`})။ Cloudflare Worker Secret ကို စစ်ဆေးပါ။`
                  : "ဘာသာပြန်ရာတွင် အမှားဖြစ်နေပါတယ်။",
            );
            if (response.status === 401 || response.status === 403 || response.status === 429 || parsedDetail.reason === "API_KEY_INVALID") {
              continue;
            }
            if (!runtimeEnv.AI) {
              throw lastTranslationError;
            }
            break;
          }
          const payload = await response.json() as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "{}";
          const parsed = JSON.parse(rawText) as { translations?: string[] };
          if (!Array.isArray(parsed.translations) || parsed.translations.length !== batch.length) {
            lastTranslationError = new Error("ဘာသာပြန်စာကြောင်းအရေအတွက် မကိုက်ညီပါ။ ပြန်ကြိုးစားပါ။");
            if (!runtimeEnv.AI) throw lastTranslationError;
            break;
          }
          batchTranslations = parsed.translations;
          break;
        }
      }

      if (!batchTranslations && runtimeEnv.AI && !signal.aborted) {
        batchTranslations = await translateBatchWithCloudflareAi(runtimeEnv.AI, prompt, batch.length, targetLanguage);
      }

      if (!batchTranslations && lastTranslationError) {
        throw lastTranslationError;
      }
    }

    if (!batchTranslations || batchTranslations.length !== batch.length) {
      throw new Error("ဘာသာပြန်စာကြောင်းအရေအတွက် မကိုက်ညီပါ။ ပြန်ကြိုးစားပါ။");
    }
    translatedLines.push(...batchTranslations);
  }

  return segments.map((segment, index) => ({
    ...segment,
    text: translatedLines[index]?.trim() || segment.text,
  }));
}

async function transcribeWithCloudflareAi(
  ai: WorkersAiBinding,
  base64Audio: string,
  targetLanguage: TargetLanguage,
  offsetSeconds: number,
  signal: AbortSignal,
  runtimeEnv: RuntimeEnv,
): Promise<{ segments: Segment[]; sourceText: string }> {
  const result = await ai.run("@cf/openai/whisper-large-v3-turbo", {
    audio: base64Audio,
  }) as {
    text?: string;
    vtt?: string;
    segments?: Array<{ start?: number; end?: number; text?: string }>;
    result?: {
      text?: string;
      vtt?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };
  };

  const payload = result.result ?? result;
  const sourceText = typeof payload.text === "string" ? payload.text.trim() : "";
  let segments = normalizeAndOffsetSegments(payload.segments ?? [], offsetSeconds);
  if (segments.length === 0 && typeof payload.vtt === "string" && payload.vtt.trim()) {
    segments = parseVttSegments(payload.vtt, offsetSeconds);
  }
  if (segments.length === 0 && sourceText) {
    segments = normalizeAndOffsetSegments([{ start: 0, end: 5, text: sourceText }], offsetSeconds);
  }

  if (targetLanguage !== "none" && segments.length > 0) {
    segments = await translateSegments(
      segments,
      targetLanguage,
      signal,
      runtimeEnv,
      [],
      undefined,
      { preferCloudflareAi: true },
    );
  }

  return { segments, sourceText };
}

async function transcribeWithGemini(
  base64Audio: string,
  mimeType: string,
  targetLanguage: TargetLanguage,
  offsetSeconds: number,
  geminiKeys: string[],
  models: string[],
  signal: AbortSignal,
): Promise<{ segments: Segment[]; sourceText: string }> {
  const languageRule = targetLanguage === "my"
    ? "Transcribe all speech and translate every subtitle line directly into natural, concise Burmese."
    : targetLanguage === "en"
      ? "Transcribe all speech and translate every subtitle line directly into natural, concise English."
      : "Transcribe all speech accurately in its original spoken language.";

  const instruction = [
    "Listen carefully to this audio clip and produce cleanly timed subtitle cues.",
    languageRule,
    "Rules:",
    "- Use timestamps `start` and `end` in seconds relative to the start (0.0s) of THIS audio clip.",
    "- Keep each subtitle cue short and readable (1-2 short lines, natural sentence/phrase breaks).",
    "- Do NOT invent dialogue when there is only silence, background music, or game sound effects. If there is no speech, return an empty `segments` array.",
  ].join("\n");

  let lastError: (Error & { status?: number }) | null = null;

  for (const geminiKey of geminiKeys) {
    for (const model of models) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "aistudio-build",
            "x-goog-api-key": geminiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType, data: base64Audio } },
                  { text: instruction },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
              responseJsonSchema: geminiAudioSchema,
            },
          }),
        },
      );

      if (response.ok) {
        const payload = await response.json() as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawJson = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "{}";
        const parsed = JSON.parse(rawJson) as {
          sourceText?: string;
          segments?: Array<{ start?: number; end?: number; text?: string }>;
        };
        return {
          segments: normalizeAndOffsetSegments(parsed.segments ?? [], offsetSeconds),
          sourceText: typeof parsed.sourceText === "string" ? parsed.sourceText : "",
        };
      }

      const detail = (await response.text().catch(() => "")).slice(0, 500);
      const parsedDetail = parseGoogleErrorDetail(detail);
      console.error("Gemini subtitle transcription failed", {
        status: response.status,
        model,
        reason: parsedDetail.reason,
        detail: parsedDetail.message,
      });

      const isRefererBlocked = /referer/i.test(parsedDetail.message);
      const isInvalidKey =
        response.status === 401 ||
        response.status === 403 ||
        parsedDetail.reason === "API_KEY_INVALID" ||
        /api key not valid/i.test(parsedDetail.message);

      const err = new Error(
        response.status === 429
          ? "Gemini Free Tier limit ပြည့်နေပါတယ်။ ခဏနားပြီး ပြန်စမ်းပါ။"
          : isRefererBlocked
            ? "GEMINI_API_KEY မှာ Website Referrer ကန့်သတ်ချက် ပါနေလို့ Server မှ ခေါ်မရပါ။ API Key Restriction ကို ဖြုတ်ပေးပါ။"
            : isInvalidKey
              ? `GEMINI_API_KEY မမှန်ကန်ပါ (${parsedDetail.reason || `HTTP ${response.status}`})။ Cloudflare Worker Secret ကို စစ်ဆေးပါ။`
              : response.status === 404
                ? `သတ်မှတ်ထားသော Gemini model (${model}) ကို မတွေ့ပါ။`
                : `အသံမှ စာသားထုတ်ယူမှု မအောင်မြင်ပါ${parsedDetail.message ? ` (${parsedDetail.message})` : ""}။`,
      ) as Error & { status?: number };
      err.status = response.status === 429 ? 429 : 502;
      lastError = err;

      // Only retry with another model on the same key when the model itself isn't found.
      if (response.status === 404) {
        continue;
      }
      // On invalid key / permission / quota error, move on to any backup key instead of burning retries on the same key.
      break;
    }
  }

  throw lastError ?? new Error("အသံမှ စာသားထုတ်ယူမှု မအောင်မြင်ပါ။");
}

export const Route = createFileRoute("/api/subtitles")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const env = await resolveSubtitlesRuntimeEnv(request);
          const groqKey = env.GROQ_API_KEY ?? "";
          const geminiKeys = [env.GEMINI_API_KEY ?? "", env.GEMINI_API_KEY_BACKUP ?? ""].filter(
            (key, index, list) => Boolean(key) && list.indexOf(key) === index,
          );
          const configuredGeminiModel = (env.GEMINI_MODEL_FAST || env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
          const geminiModels = [configuredGeminiModel, "gemini-3.5-flash-lite", "gemini-2.5-flash"].filter(
            (model, index, list) => Boolean(model) && list.indexOf(model) === index,
          );

          if (!groqKey && geminiKeys.length === 0 && !env.AI) {
            return Response.json(
              { error: "GROQ_API_KEY သို့မဟုတ် GEMINI_API_KEY မသတ်မှတ်ရသေးပါ။ Cloudflare Worker Secret ထဲမှာ ထည့်ပါ။" },
              { status: 503 },
            );
          }

          const form = await request.formData();
          const audioEntry = form.get("audio");
          const audio = audioEntry && typeof audioEntry === "object" && "arrayBuffer" in audioEntry && typeof audioEntry.arrayBuffer === "function" && "size" in audioEntry && typeof audioEntry.size === "number"
            ? (audioEntry as File)
            : null;
          const target = form.get("target");
          const rawOffset = Number(form.get("offsetSeconds") ?? "0");
          const offsetSeconds = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
          const allowEmpty = form.get("allowEmpty") === "1";

          if (!audio || audio.size < 256) {
            return Response.json(
              { error: "အသံဖိုင် မရရှိပါ။ Video ထဲမှာ အသံပါမပါ စစ်ဆေးပါ။" },
              { status: 400 },
            );
          }
          if (audio.size > 24 * 1024 * 1024) {
            return Response.json(
              { error: "အသံဖိုင် 24 MB ကျော်နေပါတယ်။ Video ကို အပိုင်းခွဲပြီး ပြန်လုပ်ပါ။" },
              { status: 413 },
            );
          }
          const targetLanguage: TargetLanguage = target === "my" || target === "en" ? target : "none";

          // Allow enough burst capacity for a 10-minute chunked video (~4-6 sequential chunks)
          // when Cloudflare KV binding is present.
          if (env.TIKTOK_SESSIONS) {
            await enforceAnonymousAiRateLimit(request, env.TIKTOK_SESSIONS, {
              minuteLimit: 20,
              dailyLimit: null,
            });
          }

          let segments: Segment[] = [];
          let sourceText = "";
          let provider: "groq" | "gemini" | "cloudflare" = "groq";

          const prepareBase64 = async () => {
            const bytes = new Uint8Array(await audio.arrayBuffer());
            const mimeType = audio.type && audio.type.startsWith("audio/") ? audio.type : "audio/wav";
            return { base64Audio: bytesToBase64(bytes), mimeType };
          };

          const runGeminiOrCloudflareFallback = async (priorError?: unknown) => {
            const { base64Audio, mimeType } = await prepareBase64();
            if (geminiKeys.length > 0) {
              try {
                provider = "gemini";
                return await transcribeWithGemini(
                  base64Audio,
                  mimeType,
                  targetLanguage,
                  offsetSeconds,
                  geminiKeys,
                  geminiModels,
                  request.signal,
                );
              } catch (geminiError) {
                if (request.signal.aborted || !env.AI) {
                  throw geminiError;
                }
                console.warn("Gemini subtitle transcription failed; falling back to Cloudflare Workers AI", {
                  error: geminiError instanceof Error ? geminiError.message : "Unknown error",
                });
                provider = "cloudflare";
                return await transcribeWithCloudflareAi(env.AI, base64Audio, targetLanguage, offsetSeconds, request.signal, env);
              }
            }
            if (env.AI) {
              provider = "cloudflare";
              return await transcribeWithCloudflareAi(env.AI, base64Audio, targetLanguage, offsetSeconds, request.signal, env);
            }
            if (priorError instanceof Error) throw priorError;
            throw new Error("GROQ_API_KEY သို့မဟုတ် GEMINI_API_KEY မသတ်မှတ်ရသေးပါ။ Cloudflare Worker Secret ထဲမှာ ထည့်ပါ။");
          };

          if (groqKey) {
            const upstream = new FormData();
            upstream.append("file", audio, audio.name || "video-audio.wav");
            upstream.append("model", "whisper-large-v3-turbo");
            upstream.append("response_format", "verbose_json");
            upstream.append("timestamp_granularities[]", "segment");
            upstream.append("temperature", "0");

            const groq = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
              method: "POST",
              headers: { Authorization: `Bearer ${groqKey}` },
              body: upstream,
              signal: request.signal,
            });

            if (groq.ok) {
              const data = await groq.json() as {
                text?: string;
                segments?: Array<{ start?: number; end?: number; text?: string }>;
              };
              segments = normalizeAndOffsetSegments(data.segments ?? [], offsetSeconds);
              if (!segments.length && data.text?.trim()) {
                segments = [{
                  start: Number(offsetSeconds.toFixed(2)),
                  end: Number((offsetSeconds + 5).toFixed(2)),
                  text: data.text.trim(),
                }];
              }
              sourceText = data.text ?? "";
              if (targetLanguage !== "none" && segments.length > 0) {
                segments = await translateSegments(
                  segments,
                  targetLanguage,
                  request.signal,
                  env,
                  geminiKeys,
                  configuredGeminiModel,
                );
              }
            } else if (geminiKeys.length > 0 || env.AI) {
              const detail = await groq.text().catch(() => "");
              console.warn("Groq failed, falling back to Gemini/Cloudflare audio transcription", {
                status: groq.status,
                detail: detail.slice(0, 200),
              });
              const fallback = await runGeminiOrCloudflareFallback();
              segments = fallback.segments;
              sourceText = fallback.sourceText;
            } else {
              const detail = await groq.text().catch(() => "");
              console.error("Groq subtitle transcription failed", { status: groq.status, detail: detail.slice(0, 500) });
              return Response.json(
                {
                  error: groq.status === 413
                    ? "Groq က အသံဖိုင်အရွယ်အစားကို လက်မခံပါ။"
                    : groq.status === 429
                      ? "Groq Free Tier limit ပြည့်နေပါတယ်။ ခဏနားပြီး ပြန်စမ်းပါ။"
                      : "အသံမှ စာသားထုတ်ယူမှု မအောင်မြင်ပါ။ API Key နဲ့ Free Tier ကို စစ်ဆေးပါ။",
                },
                { status: groq.status === 429 ? 429 : 502 },
              );
            }
          } else {
            const result = await runGeminiOrCloudflareFallback();
            segments = result.segments;
            sourceText = result.sourceText;
          }

          if (!segments.length && !allowEmpty) {
            return Response.json({ error: "အသံထဲက စကားပြောကို မတွေ့ရှိပါ။" }, { status: 422 });
          }

          return Response.json(
            { segments, sourceText, provider },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          console.error("Subtitle processing failed", error);
          const status = (error as { status?: number })?.status;
          const message = error instanceof Error ? error.message : "Subtitle ပြုလုပ်ရာတွင် အမှားဖြစ်နေပါတယ်။";
          const isRateLimited = status === 429 || /အသုံးပြုမှုများလွန်း|အသုံးပြုခွင့် ပြည့်/.test(message);
          return Response.json(
            { error: message },
            { status: isRateLimited ? 429 : status && status >= 400 ? status : 500 },
          );
        }
      },
    },
  },
});
