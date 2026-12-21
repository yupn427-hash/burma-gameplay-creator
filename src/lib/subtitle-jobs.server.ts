import { createClient } from "@supabase/supabase-js";

const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
const PART_BYTES = 8 * 1024 * 1024;
const MAX_PARTS = Math.ceil(MAX_VIDEO_BYTES / PART_BYTES);
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

type Segment = { start: number; end: number; text: string };
type UploadedPart = { partNumber: number; etag: string };
type R2Upload = {
  uploadId: string;
  uploadPart(partNumber: number, value: ArrayBuffer): Promise<{ partNumber: number; etag: string }>;
  complete(parts: UploadedPart[]): Promise<{ httpEtag: string; size: number }>;
  abort(): Promise<void>;
};
type R2Bucket = {
  createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }): Promise<R2Upload>;
  resumeMultipartUpload(key: string, uploadId: string): R2Upload;
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(key: string): Promise<{ size: number; httpEtag: string } | null>;
  delete(key: string | string[]): Promise<void>;
};
type SubtitleQuery = PromiseLike<{ data: unknown; error: unknown }> & {
  select(columns: string): SubtitleQuery;
  insert(values: Record<string, unknown>): SubtitleQuery;
  update(values: Record<string, unknown>): SubtitleQuery;
  delete(): SubtitleQuery;
  eq(column: string, value: unknown): SubtitleQuery;
  lt(column: string, value: unknown): SubtitleQuery;
  in(column: string, values: unknown[]): SubtitleQuery;
  order(column: string, options?: { ascending?: boolean }): SubtitleQuery;
  limit(count: number): SubtitleQuery;
  maybeSingle(): Promise<{ data: unknown; error: unknown }>;
  single(): Promise<{ data: unknown; error: unknown }>;
};
type SubtitleAdmin = {
  auth: { getUser(token: string): Promise<{ data: { user: { id: string } | null }; error: unknown }> };
  from(table: "subtitle_jobs"): SubtitleQuery;
};
type RuntimeEnv = {
  VIDEO_STORAGE?: R2Bucket;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL?: string;
  AI?: { run(model: string, inputs: Record<string, unknown>): Promise<unknown> };
};
type JobRow = {
  id: string;
  user_id: string;
  status: string;
  stage: string;
  source_object_key: string | null;
  file_size_bytes: number | null;
  duration_seconds: number | null;
  original_filename: string | null;
  target_language: string | null;
  progress: number;
  retry_count: number;
  last_error?: string | null;
  metadata: Record<string, unknown>;
  result: Record<string, unknown>;
};
type RequestWithRuntime = Request & { runtime?: { cloudflare?: { env?: RuntimeEnv } } };

function normalizeSecret(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/^Bearer\s+/i, "").trim();
  return value || undefined;
}

export function subtitleRuntimeEnv(request?: Request): RuntimeEnv {
  const runtime = request as RequestWithRuntime | undefined;
  const workerEnv = runtime?.runtime?.cloudflare?.env ?? {};
  const local = typeof process !== "undefined" ? process.env : {};
  return {
    VIDEO_STORAGE: workerEnv.VIDEO_STORAGE ?? (local as RuntimeEnv).VIDEO_STORAGE,
    SUPABASE_URL: workerEnv.SUPABASE_URL ?? local.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: workerEnv.SUPABASE_SERVICE_ROLE_KEY ?? local.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_PUBLISHABLE_KEY: workerEnv.SUPABASE_PUBLISHABLE_KEY ?? local.SUPABASE_PUBLISHABLE_KEY,
    GROQ_API_KEY: normalizeSecret(workerEnv.GROQ_API_KEY) ?? normalizeSecret(local.GROQ_API_KEY),
    GEMINI_API_KEY: normalizeSecret(workerEnv.GEMINI_API_KEY) ?? normalizeSecret(local.GEMINI_API_KEY),
    GEMINI_API_KEY_BACKUP: normalizeSecret(workerEnv.GEMINI_API_KEY_BACKUP) ?? normalizeSecret(local.GEMINI_API_KEY_BACKUP),
    GEMINI_MODEL_FAST: workerEnv.GEMINI_MODEL_FAST ?? local.GEMINI_MODEL_FAST,
    GEMINI_MODEL: workerEnv.GEMINI_MODEL ?? local.GEMINI_MODEL,
    AI: workerEnv.AI ?? (local as RuntimeEnv).AI,
  };
}

function createSubtitleSupabaseFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
    if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
    if ((key.startsWith("sb_publishable_") || key.startsWith("sb_secret_")) && headers.get("Authorization") === "Bearer " + key) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}

export function getSubtitleAdmin(env: RuntimeEnv): SubtitleAdmin {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Subtitle Job အတွက် Supabase server credentials မသတ်မှတ်ရသေးပါ။");
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    global: { fetch: createSubtitleSupabaseFetch(env.SUPABASE_SERVICE_ROLE_KEY) },
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as SubtitleAdmin;
}

export async function authenticateSubtitleUser(request: Request, env: RuntimeEnv) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;
  const admin = getSubtitleAdmin(env);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return { id: data.user.id, admin };
}

export function subtitleStorage(env: RuntimeEnv) {
  if (!env.VIDEO_STORAGE) throw new Error("VIDEO_STORAGE R2 binding မရရှိပါ။");
  return env.VIDEO_STORAGE;
}

export async function getOwnedSubtitleJob(admin: ReturnType<typeof getSubtitleAdmin>, jobId: string, userId: string) {
  const { data, error } = await admin.from("subtitle_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Subtitle Job အချက်အလက်ကို ဖတ်မရပါ။");
  return data as JobRow | null;
}


const GEMINI_AUDIO_SCHEMA = {
  type: "object",
  properties: {
    sourceText: { type: "string" },
    segments: { type: "array", items: {
      type: "object",
      properties: { start: { type: "number" }, end: { type: "number" }, text: { type: "string" } },
      required: ["start", "end", "text"], additionalProperties: false,
    } },
  },
  required: ["segments"], additionalProperties: false,
};
type SubtitleTranscriptionResult = { segments: Segment[]; sourceText: string };

function encodeAudioBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
  }
  return btoa(binary);
}

function normalizeTranscriptionSegments(items: Array<{ start?: number; end?: number; text?: string }> | undefined): Segment[] {
  return (items ?? [])
    .filter((item) => typeof item.start === "number" && Number.isFinite(item.start)
      && typeof item.end === "number" && Number.isFinite(item.end)
      && typeof item.text === "string" && item.text.trim())
    .slice(0, 600)
    .map((item) => ({ start: Math.max(0, item.start!), end: Math.max(Math.max(0, item.start!), item.end!), text: item.text!.trim() }));
}

function parseVttTime(value: string): number {
  const parts = value.trim().replace(",", ".").split(":");
  if (parts.length === 3) return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  if (parts.length === 2) return Number(parts[0]) * 60 + Number(parts[1]);
  return Number(parts[0]);
}

function parseTranscriptionVtt(value: string): Segment[] {
  const segments: Segment[] = [];
  for (const block of value.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) continue;
    const times = lines[index]!.split("-->").map((part) => part.trim().split(/\s+/)[0] ?? "");
    const start = parseVttTime(times[0] ?? "");
    const end = parseVttTime(times[1] ?? "");
    const text = lines.slice(index + 1).join(" ").trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start && text) segments.push({ start, end, text });
    if (segments.length >= 600) break;
  }
  return segments;
}

async function transcribeWithGemini(base64Audio: string, mimeType: string, env: RuntimeEnv): Promise<SubtitleTranscriptionResult> {
  const keys = [...new Set([normalizeSecret(env.GEMINI_API_KEY), normalizeSecret(env.GEMINI_API_KEY_BACKUP)]
    .filter((key): key is string => Boolean(key)))];
  if (!keys.length) throw new Error("GEMINI_API_KEY မသတ်မှတ်ရသေးပါ။");
  const configuredModel = (env.GEMINI_MODEL_FAST || env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  const models = [...new Set([configuredModel, "gemini-3.5-flash-lite", "gemini-2.5-flash"].filter(Boolean))];
  const instruction = [
    "Listen carefully and produce cleanly timed subtitle cues.",
    "Transcribe all speech accurately in its original spoken language. Do not translate.",
    "Use start and end timestamps in seconds relative to the beginning of this audio clip.",
    "Keep cues short and readable. Do not invent dialogue for silence, music, or game sound effects.",
    "Return an empty segments array if there is no speech.",
  ].join("\n");
  let lastError: Error | null = null;
  for (const key of keys) {
    for (const model of models) {
      let response: Response;
      try {
        response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": "aistudio-build", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ inlineData: { mimeType, data: base64Audio } }, { text: instruction }] }],
            generationConfig: { temperature: 0, responseMimeType: "application/json", responseJsonSchema: GEMINI_AUDIO_SCHEMA },
          }),
        });
      } catch (error) {
        lastError = error instanceof Error ? error : new Error("Gemini transcription request failed.");
        break;
      }
      if (response.ok) {
        try {
          const payload = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          const raw = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "{}";
          const parsed = JSON.parse(raw) as { sourceText?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
          return { segments: normalizeTranscriptionSegments(parsed.segments), sourceText: typeof parsed.sourceText === "string" ? parsed.sourceText : "" };
        } catch (error) {
          lastError = error instanceof Error ? error : new Error("Gemini returned invalid transcription JSON.");
          break;
        }
      }
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      lastError = new Error(response.status === 429 ? "Gemini Free Tier limit ပြည့်နေပါသည်။"
        : response.status === 401 || response.status === 403 || detail.includes("API_KEY_INVALID")
          ? "GEMINI_API_KEY မမှန်ကန်ပါ။ Cloudflare Worker Secret ကို စစ်ဆေးပါ။"
          : response.status === 404 ? "Gemini model " + model + " ကို မတွေ့ပါ။"
            : "Gemini transcription မအောင်မြင်ပါ (HTTP " + response.status + ").");
      if (response.status === 404) continue;
      break;
    }
  }
  throw lastError ?? new Error("Gemini transcription မအောင်မြင်ပါ။");
}

async function transcribeWithCloudflareAi(base64Audio: string, env: RuntimeEnv): Promise<SubtitleTranscriptionResult> {
  if (!env.AI) throw new Error("Cloudflare Workers AI binding မရရှိပါ။");
  const result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: base64Audio }) as {
    text?: string; vtt?: string; segments?: Array<{ start?: number; end?: number; text?: string }>;
    result?: { text?: string; vtt?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
  };
  const payload = result.result ?? result;
  const sourceText = typeof payload.text === "string" ? payload.text.trim() : "";
  let segments = normalizeTranscriptionSegments(payload.segments);
  if (!segments.length && typeof payload.vtt === "string" && payload.vtt.trim()) segments = parseTranscriptionVtt(payload.vtt);
  if (!segments.length && sourceText) segments = [{ start: 0, end: 5, text: sourceText }];
  return { segments, sourceText };
}

export async function transcribeSubtitleAudio(audioBytes: ArrayBuffer, mimeType: string, env: RuntimeEnv): Promise<SubtitleTranscriptionResult> {
  if (audioBytes.byteLength < 1024 || audioBytes.byteLength > MAX_AUDIO_BYTES) throw new Error("Audio ဖိုင်အရွယ်အစား မမှန်ကန်ပါ။");
  const bytes = new Uint8Array(audioBytes);
  let base64Audio: string | undefined;
  const getBase64Audio = () => base64Audio ??= encodeAudioBase64(bytes);
  const safeMimeType = mimeType.startsWith("audio/") ? mimeType : "audio/webm";
  const extension = safeMimeType === "audio/mp4" ? "m4a" : safeMimeType === "audio/ogg" ? "ogg" : safeMimeType === "audio/mpeg" ? "mp3" : "webm";
  const groqKey = normalizeSecret(env.GROQ_API_KEY);
  let groqError: Error | null = null;
  if (groqKey) {
    try {
      const form = new FormData();
      form.append("file", new File([audioBytes], "video-audio." + extension, { type: safeMimeType }));
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "segment");
      form.append("temperature", "0");
      const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST", headers: { Authorization: "Bearer " + groqKey }, body: form,
      });
      if (response.ok) {
        const transcript = await response.json() as { text?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
        let segments = normalizeTranscriptionSegments(transcript.segments);
        if (!segments.length && transcript.text?.trim()) segments = [{ start: 0, end: 5, text: transcript.text.trim() }];
        return { segments, sourceText: transcript.text ?? "" };
      }
      groqError = new Error(response.status === 429 ? "Groq quota ပြည့်နေပါသည်။ Gemini သို့ fallback ပြောင်းနေပါသည်။"
        : "Groq transcription မအောင်မြင်ပါ (HTTP " + response.status + ").");
    } catch (error) {
      groqError = error instanceof Error ? error : new Error("Groq transcription request failed.");
    }
  }
  const hasGemini = Boolean(normalizeSecret(env.GEMINI_API_KEY) || normalizeSecret(env.GEMINI_API_KEY_BACKUP));
  let geminiError: Error | null = null;
  if (hasGemini) {
    try {
      return await transcribeWithGemini(getBase64Audio(), safeMimeType, env);
    } catch (error) {
      geminiError = error instanceof Error ? error : new Error("Gemini transcription မအောင်မြင်ပါ။");
    }
  }
  if (env.AI) {
    try {
      return await transcribeWithCloudflareAi(getBase64Audio(), env);
    } catch (error) {
      if (!geminiError && !groqError) geminiError = error instanceof Error ? error : new Error("Cloudflare Workers AI transcription မအောင်မြင်ပါ။");
    }
  }
  if (geminiError) throw geminiError;
  if (groqError) throw groqError;
  throw new Error("GROQ_API_KEY, GEMINI_API_KEY သို့မဟုတ် Cloudflare Workers AI binding မသတ်မှတ်ရသေးပါ။");
}

export async function processNextSubtitleJob(env: RuntimeEnv) {
  const admin = getSubtitleAdmin(env);
  const storage = subtitleStorage(env);
  const staleBefore = new Date(Date.now() - 8 * 60 * 1000).toISOString();
  const staleTranscribing = await admin.from("subtitle_jobs").update({ status: "processing", updated_at: new Date().toISOString() })
    .eq("status", "transcribing").lt("updated_at", staleBefore).select("id").maybeSingle();
  if (staleTranscribing.error) throw new Error("Stale transcription job recovery မအောင်မြင်ပါ။");
  if (!staleTranscribing.data) {
    const staleTranslating = await admin.from("subtitle_jobs").update({ status: "processing", updated_at: new Date().toISOString() })
      .eq("status", "translating").lt("updated_at", staleBefore).select("id").maybeSingle();
    if (staleTranslating.error) throw new Error("Stale translation job recovery မအောင်မြင်ပါ။");
  }
  const { data: job, error } = await admin.from("subtitle_jobs")
    .select("*")
    .eq("status", "processing")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Subtitle Job queue ကို ဖတ်မရပါ။");
  if (!job) return { processed: false };
  const row = job as JobRow;
  if (row.stage !== "transcription" && row.stage !== "translation") return { processed: false };
  const claimedStatus = row.stage === "transcription" ? "transcribing" : "translating";
  const { data: claimed, error: claimError } = await admin.from("subtitle_jobs").update({
    status: claimedStatus, updated_at: new Date().toISOString(),
  }).eq("id", row.id).eq("status", "processing").eq("stage", row.stage).select("id").maybeSingle();
  if (claimError) throw new Error("Subtitle Job ကို claim လုပ်မရပါ။");
  if (!claimed) return { processed: false };

  try {
    if (row.stage === "transcription") {
      const audioKey = typeof row.metadata?.audioObjectKey === "string" ? row.metadata.audioObjectKey : "";
      if (!audioKey) throw new Error("Audio upload မတွေ့ပါ။");
      const audioObject = await storage.get(audioKey);
      if (!audioObject) throw new Error("R2 တွင် Audio ဖိုင် မတွေ့ပါ။");
      const audioBytes = await audioObject.arrayBuffer();
      const audioMime = typeof row.metadata?.audioMimeType === "string" ? row.metadata.audioMimeType : "audio/webm";
      const { segments, sourceText } = await transcribeSubtitleAudio(audioBytes, audioMime, env);
      if (!segments.length) throw new Error("အသံထဲမှ စကားပြောစာသား မတွေ့ပါ။");

      const target = row.target_language === "my" || row.target_language === "en" ? row.target_language : "none";
      if (target === "none") {
        await admin.from("subtitle_jobs").update({
          status: "ready", stage: "editing", progress: 100,
          result: { segments, sourceText },
          last_error: null, updated_at: new Date().toISOString(), completed_at: new Date().toISOString(),
        }).eq("id", row.id);
        await storage.delete(audioKey);
      } else {
        await admin.from("subtitle_jobs").update({
          status: "processing", stage: "translation", progress: 60,
          result: { segments, sourceText },
          metadata: { ...row.metadata, translationOffset: 0 },
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
      }
      return { processed: true, jobId: row.id, stage: "transcription" };
    }

    const target = row.target_language === "my" || row.target_language === "en" ? row.target_language : "none";
    const savedSegments = Array.isArray(row.result?.segments) ? row.result.segments as Segment[] : [];
    const offset = Number.isInteger(row.metadata?.translationOffset) ? Number(row.metadata.translationOffset) : 0;
    if (target === "none" || !savedSegments.length || offset < 0 || offset >= savedSegments.length) {
      throw new Error("ဘာသာပြန်ရန် Subtitle အချက်အလက် မရှိပါ။");
    }
    const batch = savedSegments.slice(offset, offset + 60);
    const { askJson } = await import("@/lib/ai.server");
    const schema = {
      type: "object",
      properties: { translations: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 60 } },
      required: ["translations"],
      additionalProperties: false,
    };
    const translated = await askJson<{ translations: string[] }>(
      "Translate these timed subtitle lines into " + (target === "my" ? "natural, concise Burmese" : "natural, concise English") +
      ". Keep meaning, names, game terms and line order. Do not add explanations. Return exactly one translated string for each numbered line.\n\n" +
      batch.map((item, index) => (index + 1) + ". " + item.text).join("\n"),
      "subtitle-translation", schema,
      { language: target, cacheTtlSeconds: 0, runtimeEnv: env },
    );
    if (translated.translations.length !== batch.length) throw new Error("ဘာသာပြန်စာကြောင်းအရေအတွက် မကိုက်ညီပါ။");
    const updatedSegments = savedSegments.map((item, index) => index >= offset && index < offset + batch.length
      ? { ...item, text: translated.translations[index - offset] || item.text }
      : item);
    const nextOffset = offset + batch.length;
    const finished = nextOffset >= savedSegments.length;
    await admin.from("subtitle_jobs").update({
      status: finished ? "ready" : "processing",
      stage: finished ? "editing" : "translation",
      progress: finished ? 100 : Math.min(95, 60 + Math.round(nextOffset / savedSegments.length * 35)),
      result: { ...row.result, segments: updatedSegments },
      metadata: { ...row.metadata, translationOffset: nextOffset },
      last_error: null,
      updated_at: new Date().toISOString(),
      ...(finished ? { completed_at: new Date().toISOString() } : {}),
    }).eq("id", row.id);
    if (finished && typeof row.metadata?.audioObjectKey === "string") {
      await storage.delete(row.metadata.audioObjectKey);
    }
    return { processed: true, jobId: row.id, stage: "translation", translated: nextOffset, total: savedSegments.length, finished };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Subtitle processing မအောင်မြင်ပါ။";
    await admin.from("subtitle_jobs").update({
      status: "failed", last_error: message, updated_at: new Date().toISOString(),
    }).eq("id", row.id);
    return { processed: true, jobId: row.id, failed: true, error: message };
  }
}

export const subtitleUploadLimits = { MAX_VIDEO_BYTES, PART_BYTES, MAX_PARTS, MAX_AUDIO_BYTES };
