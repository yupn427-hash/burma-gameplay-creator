import { createFileRoute } from "@tanstack/react-router";

type WorkerEnv = {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_VIDEO_MODEL?: string;
};

type AnalysisRow = {
  id: string;
  user_id: string;
  status: string;
  video_path: string | null;
  video_name: string | null;
  game: string | null;
  aspect_ratio: string;
  result: Record<string, unknown> | null;
  error: string | null;
};

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const DAILY_ANALYSIS_LIMIT = 5;
const VIDEO_MIME_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

const resultSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    highlights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          startSeconds: { type: "number" },
          endSeconds: { type: "number" },
          title: { type: "string" },
          reason: { type: "string" },
          score: { type: "integer" },
          editNotes: { type: "string" },
        },
        required: ["startSeconds", "endSeconds", "title", "reason", "score", "editNotes"],
      },
    },
    timeline: {
      type: "array",
      items: {
        type: "object",
        properties: {
          timestampSeconds: { type: "number" },
          event: { type: "string" },
          confidence: { type: "string" },
        },
        required: ["timestampSeconds", "event", "confidence"],
      },
    },
    editingSuggestions: { type: "array", items: { type: "string" } },
    aspectRatioAdvice: { type: "string" },
    confidenceNotes: { type: "string" },
  },
  required: ["summary", "highlights", "timeline", "editingSuggestions", "aspectRatioAdvice", "confidenceNotes"],
};

function runtimeEnv(request: Request): WorkerEnv {
  const env = (request as Request & {
    runtime?: { cloudflare?: { env?: WorkerEnv } };
  }).runtime?.cloudflare?.env;
  if (!env?.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Server configuration မပြည့်စုံပါ။");
  }
  return env;
}

function dbHeaders(env: WorkerEnv) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
    "Content-Type": "application/json",
  };
}

async function authenticatedUser(request: Request, env: WorkerEnv): Promise<string> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) throw new Error("အကောင့်ဝင်ပြီးမှ Video Analysis ပြုလုပ်နိုင်ပါသည်။");
  const response = await fetch(`${env.SUPABASE_URL!.replace(/\/$/, "")}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: authorization, "Cache-Control": "no-store" },
  });
  if (!response.ok) throw new Error("App အကောင့်ကို အတည်ပြု၍ မရပါ။ ပြန်ဝင်ပြီး ကြိုးစားပါ။");
  const user = await response.json() as { id?: string };
  if (!user.id) throw new Error("App အသုံးပြုသူ ID မရရှိပါ။");
  return user.id;
}

async function createGeminiFile(bytes: Uint8Array, mimeType: string, displayName: string, env: WorkerEnv) {
  const keys = [
    ...(env.GEMINI_API_KEY?.trim() ? [{ key: env.GEMINI_API_KEY, slot: "primary" as const }] : []),
    ...(env.GEMINI_API_KEY_BACKUP?.trim() ? [{ key: env.GEMINI_API_KEY_BACKUP, slot: "backup" as const }] : []),
  ];
  if (!keys.length) throw new Error("GEMINI_API_KEY သို့မဟုတ် GEMINI_API_KEY_BACKUP မသတ်မှတ်ရသေးပါ။");

  let lastError = "Gemini File API upload မအောင်မြင်ပါ။";
  for (const candidate of keys) {
    try {
      const start = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
        method: "POST",
        headers: {
          "x-goog-api-key": candidate.key!,
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
          "X-Goog-Upload-Header-Content-Type": mimeType,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ file: { display_name: displayName.slice(0, 100) } }),
      });
      if (!start.ok) {
        lastError = `Gemini upload initialization failed (HTTP ${start.status}).`;
        continue;
      }
      const uploadUrl = start.headers.get("x-goog-upload-url");
      if (!uploadUrl) {
        lastError = "Gemini upload URL မရရှိပါ။";
        continue;
      }
      const upload = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "x-goog-api-key": candidate.key!,
          "X-Goog-Upload-Offset": "0",
          "X-Goog-Upload-Command": "upload, finalize",
          "Content-Type": mimeType,
        },
        body: (() => { const copy = new ArrayBuffer(bytes.byteLength); new Uint8Array(copy).set(bytes); return copy; })(),
      });
      const payload = await upload.json() as { file?: { name?: string; uri?: string; mimeType?: string; state?: string }; error?: { message?: string } };
      if (!upload.ok || !payload.file?.name || !payload.file.uri) {
        lastError = payload.error?.message || `Gemini video upload failed (HTTP ${upload.status}).`;
        continue;
      }
      return {
        name: payload.file.name,
        uri: payload.file.uri,
        mimeType: payload.file.mimeType || mimeType,
        state: payload.file.state || "PROCESSING",
        keySlot: candidate.slot,
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }
  throw new Error(lastError);
}

async function getAnalysisRow(env: WorkerEnv, userId: string, id: string): Promise<AnalysisRow | null> {
  const query = new URLSearchParams({
    select: "id,user_id,status,video_path,video_name,game,aspect_ratio,result,error",
    id: `eq.${id}`,
    user_id: `eq.${userId}`,
    limit: "1",
  });
  const response = await fetch(`${env.SUPABASE_URL!.replace(/\/$/, "")}/rest/v1/gameplay_analyses?${query}`, {
    headers: dbHeaders(env),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Video Analysis မှတ်တမ်းကို ရယူ၍ မရပါ။");
  const rows = await response.json() as AnalysisRow[];
  return rows[0] ?? null;
}

async function updateAnalysis(env: WorkerEnv, userId: string, id: string, patch: Record<string, unknown>, expectedStatus?: string): Promise<AnalysisRow | null> {
  const query = new URLSearchParams({ id: `eq.${id}`, user_id: `eq.${userId}`, select: "id,user_id,status,video_path,video_name,game,aspect_ratio,result,error" });
  if (expectedStatus) query.set("status", `eq.${expectedStatus}`);
  const response = await fetch(`${env.SUPABASE_URL!.replace(/\/$/, "")}/rest/v1/gameplay_analyses?${query}`, {
    method: "PATCH",
    headers: { ...dbHeaders(env), Prefer: "return=representation" },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error("Video Analysis မှတ်တမ်းကို အပ်ဒိတ်လုပ်၍ မရပါ။");
  const rows = await response.json() as AnalysisRow[];
  return rows[0] ?? null;
}

async function deleteGeminiFile(name: string, key: string) {
  try {
    await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}`, {
      method: "DELETE",
      headers: { "x-goog-api-key": key },
    });
  } catch { /* Gemini Files expire automatically; deletion is best effort. */ }
}

function parseInteractionText(interaction: { steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> }): string {
  return (interaction.steps ?? [])
    .filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? [])
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
}

function parseAnalysis(text: string) {
  const cleaned = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (typeof parsed.summary !== "string" || !Array.isArray(parsed.highlights) ||
      !Array.isArray(parsed.timeline) || !Array.isArray(parsed.editingSuggestions) ||
      typeof parsed.aspectRatioAdvice !== "string" || typeof parsed.confidenceNotes !== "string") {
    throw new Error("AI မှ ပြန်လာသော Analysis ပုံစံ မမှန်ကန်ပါ။ ထပ်မံစမ်းကြည့်ပါ။");
  }
  return parsed;
}

export const Route = createFileRoute("/api/gameplay/analyze")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let env: WorkerEnv | undefined;
        let userId: string;
        try {
          env = runtimeEnv(request);
          userId = await authenticatedUser(request, env);
          const input = await request.json() as {
            videoPath?: string;
            videoName?: string;
            game?: string;
            aspectRatio?: string;
            language?: "my" | "en";
          };
          const videoPath = input.videoPath?.trim() ?? "";
          if (!videoPath || !videoPath.startsWith(`${userId}/`) || videoPath.includes("..")) {
            return Response.json({ error: "သင့်အကောင့်ပိုင် Video ဖိုင်ကိုသာ စစ်ဆေးနိုင်ပါသည်။" }, { status: 400 });
          }

          const base = env.SUPABASE_URL!.replace(/\/$/, "");
          const today = new Date();
          const dayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString();
          const dailyQuery = new URLSearchParams({
            select: "id",
            user_id: `eq.${userId}`,
            created_at: `gte.${dayStart}`,
            limit: String(DAILY_ANALYSIS_LIMIT),
          });
          const dailyResponse = await fetch(`${base}/rest/v1/gameplay_analyses?${dailyQuery}`, { headers: dbHeaders(env), cache: "no-store" });
          if (!dailyResponse.ok) throw new Error("နေ့စဉ် Analysis အသုံးပြုမှုကို စစ်ဆေး၍ မရပါ။");
          const dailyRows = await dailyResponse.json() as Array<{ id: string }>;
          if (dailyRows.length >= DAILY_ANALYSIS_LIMIT) {
            return Response.json({ error: "နေ့စဉ် Gameplay Video Analysis ၅ ကြိမ် ပြည့်သွားပါပြီ။ နောက်နေ့မှ ပြန်ကြိုးစားပါ။" }, { status: 429 });
          }

          const encodedPath = videoPath.split("/").map(encodeURIComponent).join("/");
          const videoResponse = await fetch(`${base}/storage/v1/object/authenticated/gameplay-videos/${encodedPath}`, {
            headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}` },
          });
          if (!videoResponse.ok) throw new Error("Private Storage မှ Video ကို ရယူ၍ မရပါ။");
          const mimeType = (videoResponse.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          if (!VIDEO_MIME_TYPES.has(mimeType)) throw new Error("MP4, WebM သို့မဟုတ် MOV Video ဖိုင်သာ တင်နိုင်ပါသည်။");
          const bytes = new Uint8Array(await videoResponse.arrayBuffer());
          if (!bytes.byteLength || bytes.byteLength > MAX_VIDEO_BYTES) throw new Error("Video ဖိုင်အရွယ်အစားသည် ၅၀ MB ထက် မကျော်ရပါ။");

          const geminiFile = await createGeminiFile(bytes, mimeType, input.videoName || "gameplay-video", env);
          const result = {
            geminiFileName: geminiFile.name,
            geminiFileUri: geminiFile.uri,
            mimeType: geminiFile.mimeType,
            keySlot: geminiFile.keySlot,
            language: input.language === "en" ? "en" : "my",
          };
          const createResponse = await fetch(`${base}/rest/v1/gameplay_analyses`, {
            method: "POST",
            headers: { ...dbHeaders(env), Prefer: "return=representation" },
            body: JSON.stringify({
              user_id: userId,
              kind: "gameplay",
              video_path: videoPath,
              video_name: (input.videoName || "gameplay-video").slice(0, 180),
              game: (input.game || "").slice(0, 100),
              aspect_ratio: ["16:9", "9:16", "1:1"].includes(input.aspectRatio || "") ? input.aspectRatio : "16:9",
              status: "processing",
              result,
            }),
          });
          const rows = await createResponse.json() as Array<{ id: string }>;
          if (!createResponse.ok || !rows[0]?.id) {
            await deleteGeminiFile(geminiFile.name, geminiFile.keySlot === "backup" ? env.GEMINI_API_KEY_BACKUP! : env.GEMINI_API_KEY!);
            throw new Error("Gameplay Analysis မှတ်တမ်းကို ဖန်တီး၍ မရပါ။");
          }
          return Response.json({ id: rows[0].id, status: "processing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Gameplay Video Analysis စတင်၍ မရပါ။";
          return Response.json({ error: message }, { status: message.includes("အကောင့်") ? 401 : 500 });
        }
      },

      GET: async ({ request }) => {
        try {
          const env = runtimeEnv(request);
          const userId = await authenticatedUser(request, env);
          const id = new URL(request.url).searchParams.get("id") || "";
          if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Analysis ID မမှန်ကန်ပါ။" }, { status: 400 });
          const row = await getAnalysisRow(env, userId, id);
          if (!row) return Response.json({ error: "Video Analysis မှတ်တမ်း မတွေ့ပါ။" }, { status: 404 });
          if (row.status === "completed") return Response.json({ id, status: row.status, result: row.result }, { headers: { "Cache-Control": "no-store" } });
          if (row.status === "failed") return Response.json({ id, status: row.status, error: row.error || "Analysis မအောင်မြင်ပါ။" }, { status: 200, headers: { "Cache-Control": "no-store" } });
          if (row.status === "starting") {
            const startedAt = Date.parse(String(row.result?.interactionStartedAt ?? ""));
            if (Number.isFinite(startedAt) && Date.now() - startedAt > 120_000) {
              await updateAnalysis(env, userId, id, { status: "processing" }, "starting");
            } else {
              return Response.json({ id, status: row.status }, { status: 202, headers: { "Cache-Control": "no-store" } });
            }
          }

          const internal = row.result ?? {};
          const fileName = typeof internal.geminiFileName === "string" ? internal.geminiFileName : "";
          const fileUri = typeof internal.geminiFileUri === "string" ? internal.geminiFileUri : "";
          const mimeType = typeof internal.mimeType === "string" ? internal.mimeType : "video/mp4";
          const keySlot = internal.keySlot === "backup" ? "backup" : "primary";
          const key = keySlot === "backup" ? env.GEMINI_API_KEY_BACKUP : env.GEMINI_API_KEY;
          if (!fileName || !fileUri || !key) throw new Error("Gemini Video Analysis အတွက် လိုအပ်သော File သို့မဟုတ် API Key မရှိပါ။");

          const base = env.SUPABASE_URL!.replace(/\/$/, "");
          const interactionId = typeof internal.interactionId === "string" ? internal.interactionId : "";

          if (interactionId) {
            const interactionResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(interactionId)}`, {
              headers: { "x-goog-api-key": key, "Cache-Control": "no-store" },
            });
            const interaction = await interactionResponse.json() as {
              status?: string;
              steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
              error?: { message?: string };
            };
            if (!interactionResponse.ok) throw new Error(interaction.error?.message || "Gemini Interaction ကို စစ်ဆေး၍ မရပါ။");
            if (interaction.status === "in_progress") return Response.json({ id, status: "analyzing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
            if (interaction.status !== "completed") {
              await updateAnalysis(env, userId, id, { status: "failed", error: "Gemini Analysis မပြီးဆုံးနိုင်ပါ။" });
              await deleteGeminiFile(fileName, key);
              return Response.json({ id, status: "failed", error: "Gemini Analysis မပြီးဆုံးနိုင်ပါ။" }, { headers: { "Cache-Control": "no-store" } });
            }
            const analysis = parseAnalysis(parseInteractionText(interaction));
            await updateAnalysis(env, userId, id, { status: "completed", result: analysis, error: null });
            await deleteGeminiFile(fileName, key);
            return Response.json({ id, status: "completed", result: analysis }, { headers: { "Cache-Control": "no-store" } });
          }

          const fileResponse = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}`, {
            headers: { "x-goog-api-key": key, "Cache-Control": "no-store" },
          });
          const file = await fileResponse.json() as { state?: string; error?: { message?: string } };
          if (!fileResponse.ok) throw new Error(file.error?.message || "Gemini Video File Status ကို ရယူ၍ မရပါ။");
          if (file.state === "PROCESSING") return Response.json({ id, status: "processing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
          if (file.state === "FAILED") {
            await updateAnalysis(env, userId, id, { status: "failed", error: "Gemini က Video ဖိုင်ကို ဖတ်၍ မရပါ။" });
            await deleteGeminiFile(fileName, key);
            return Response.json({ id, status: "failed", error: "Gemini က Video ဖိုင်ကို ဖတ်၍ မရပါ။" }, { headers: { "Cache-Control": "no-store" } });
          }
          if (file.state !== "ACTIVE") return Response.json({ id, status: "processing" }, { status: 202, headers: { "Cache-Control": "no-store" } });

          const claimed = await updateAnalysis(env, userId, id, {
            status: "starting",
            result: { ...internal, interactionStartedAt: new Date().toISOString() },
          }, "processing");
          if (!claimed) return Response.json({ id, status: "starting" }, { status: 202, headers: { "Cache-Control": "no-store" } });

          const language = internal.language === "en" ? "English" : "natural Burmese";
          const prompt = `Analyze this gameplay video for a creator. Game: ${row.game || "not specified"}. Original aspect ratio: ${row.aspect_ratio || "16:9"}.
Return a concise, accurate edit review in the required JSON schema. Identify only events actually visible or audible. Suggest highlight start/end timestamps in seconds, with a short title, why it works as a clip, a 0-100 editorial potential score (not a prediction of views), and practical edit notes. Include a short timeline of notable moments with confidence labels. If fast gameplay is ambiguous, state uncertainty instead of inventing kills, wins, ranks, abilities, dialogue, or outcomes. Do not claim to have measured audience retention or social performance. Keep recommendations compatible with the original aspect ratio; do not recommend cropping or stretching the source. The creator-facing text language must be ${language}. Keep descriptions non-graphic and focused on gameplay/editing.`;
          const interactionResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
            method: "POST",
            headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: env.GEMINI_VIDEO_MODEL || "gemini-3.6-flash",
              input: [
                { type: "video", uri: fileUri, mime_type: mimeType },
                { type: "text", text: prompt },
              ],
              response_format: { type: "text", mime_type: "application/json", schema: resultSchema },
              generation_config: { max_output_tokens: 4096, thinking_level: "low" },
              background: true,
              store: true,
            }),
          });
          const interaction = await interactionResponse.json() as { id?: string; status?: string; steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>; error?: { message?: string } };
          if (!interactionResponse.ok || !interaction.id) {
            await updateAnalysis(env, userId, id, { status: "failed", error: interaction.error?.message || "Gemini Analysis စတင်၍ မရပါ။" });
            await deleteGeminiFile(fileName, key);
            throw new Error(interaction.error?.message || "Gemini Analysis စတင်၍ မရပါ။");
          }
          if (interaction.status === "completed") {
            const analysis = parseAnalysis(parseInteractionText(interaction));
            await updateAnalysis(env, userId, id, { status: "completed", result: analysis, error: null });
            await deleteGeminiFile(fileName, key);
            return Response.json({ id, status: "completed", result: analysis }, { headers: { "Cache-Control": "no-store" } });
          }
          await updateAnalysis(env, userId, id, {
            status: "analyzing",
            result: { ...internal, interactionId: interaction.id },
          });
          return Response.json({ id, status: "analyzing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Gameplay Video Analysis မအောင်မြင်ပါ။";
          return Response.json({ error: message }, { status: message.includes("အကောင့်") ? 401 : 500 });
        }
      },
    },
  },
});
