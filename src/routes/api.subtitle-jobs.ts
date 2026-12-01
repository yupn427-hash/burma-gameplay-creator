import { createFileRoute } from "@tanstack/react-router";
import {
  authenticateSubtitleUser,
  getOwnedSubtitleJob,
  subtitleRuntimeEnv,
  subtitleStorage,
  subtitleUploadLimits,
} from "@/lib/subtitle-jobs.server";

const safeJson = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export const Route = createFileRoute("/api/subtitle-jobs")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const env = subtitleRuntimeEnv(request);
          const auth = await authenticateSubtitleUser(request, env);
          if (!auth) return safeJson({ error: "အကောင့်ဝင်ထားရန် လိုအပ်ပါသည်။" }, 401);
          const url = new URL(request.url);
          const jobId = url.searchParams.get("jobId") ?? "";
          if (!/^[0-9a-f-]{36}$/i.test(jobId)) return safeJson({ error: "Job ID မမှန်ကန်ပါ။" }, 400);
          const job = await getOwnedSubtitleJob(auth.admin, jobId, auth.id);
          if (!job) return safeJson({ error: "Job ကို မတွေ့ပါ။" }, 404);
          return safeJson({
            jobId: job.id,
            status: job.status,
            stage: job.stage,
            progress: job.progress,
            result: job.result,
            error: job.last_error,
            uploadedParts: Array.isArray(job.metadata?.uploadedParts) ? job.metadata.uploadedParts : [],
            partSize: subtitleUploadLimits.PART_BYTES,
            fileSize: job.file_size_bytes,
            filename: job.original_filename,
          }, 200);
        } catch (error) {
          console.error("Subtitle job status error", error);
          return safeJson({ error: "Job အခြေအနေကို ဖတ်မရပါ။" }, 500);
        }
      },
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const action = url.searchParams.get("action") ?? "";
        try {
          const env = subtitleRuntimeEnv(request);
          const auth = await authenticateSubtitleUser(request, env);
          if (!auth) return safeJson({ error: "အကောင့်ဝင်ထားရန် လိုအပ်ပါသည်။" }, 401);
          const storage = subtitleStorage(env);

          if (action === "init") {
            const body = await request.json() as { filename?: string; fileSize?: number; mimeType?: string; duration?: number };
            const filename = typeof body.filename === "string" ? Array.from(body.filename).map((char) => char === "/" || char === "\\" || char.charCodeAt(0) < 32 ? "_" : char).join("").slice(0, 180) : "";
            const fileSize = Number(body.fileSize);
            const duration = Number(body.duration);
            const mimeType = body.mimeType ?? "";
            if (!filename || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > subtitleUploadLimits.MAX_VIDEO_BYTES) {
              return safeJson({ error: "Video ဖိုင်သည် 1GB အောက် ဖြစ်ရပါမည်။" }, 400);
            }
            if (!["video/mp4", "video/webm", "video/quicktime"].includes(mimeType)) return safeJson({ error: "MP4, WebM သို့မဟုတ် MOV ဖိုင်သာ တင်နိုင်ပါသည်။" }, 400);
            if (!Number.isFinite(duration) || duration <= 0 || duration > 600) return safeJson({ error: "Video ကြာချိန်သည် ၁၀ မိနစ်အောက် ဖြစ်ရပါမည်။" }, 400);

            const { data: inserted, error: insertError } = await auth.admin.from("subtitle_jobs").insert({
              user_id: auth.id,
              status: "uploading",
              stage: "upload",
              original_filename: filename,
              file_size_bytes: fileSize,
              duration_seconds: duration,
              progress: 0,
              metadata: { mimeType, uploadedParts: [] },
              expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            }).select("id").single();
            const insertedRow = inserted as { id?: string } | null;
            if (insertError || !insertedRow?.id) throw new Error("Subtitle Job ကို ဖန်တီးမရပါ။");
            const jobId = insertedRow.id;
            const objectKey = `subtitle-sources/${auth.id}/${jobId}/source`;
            let createdUploadId = "";
            try {
              const upload = await storage.createMultipartUpload(objectKey, { httpMetadata: { contentType: mimeType } });
              createdUploadId = upload.uploadId;
              const { error } = await auth.admin.from("subtitle_jobs").update({
                source_object_key: objectKey,
                metadata: { mimeType, uploadId: upload.uploadId, uploadedParts: [], partSize: subtitleUploadLimits.PART_BYTES },
                updated_at: new Date().toISOString(),
              }).eq("id", jobId).eq("user_id", auth.id);
              if (error) throw error;
              return safeJson({ jobId, uploadId: upload.uploadId, partSize: subtitleUploadLimits.PART_BYTES, totalParts: Math.ceil(fileSize / subtitleUploadLimits.PART_BYTES) }, 201);
            } catch (error) {
              if (createdUploadId) {
                try { await storage.resumeMultipartUpload(objectKey, createdUploadId).abort(); } catch { /* Best-effort cleanup for a failed init. */ }
              }
              await auth.admin.from("subtitle_jobs").delete().eq("id", jobId).eq("user_id", auth.id);
              throw error;
            }
          }

          if (action === "complete") {
            const body = await request.json() as { jobId?: string };
            const jobId = body.jobId ?? "";
            if (!/^[0-9a-f-]{36}$/i.test(jobId)) return safeJson({ error: "Job ID မမှန်ကန်ပါ။" }, 400);
            const job = await getOwnedSubtitleJob(auth.admin, jobId, auth.id);
            if (!job || job.status !== "uploading" || !job.source_object_key) return safeJson({ error: "ဆက်လက်တင်နိုင်သော Upload မတွေ့ပါ။" }, 404);
            const uploadId = typeof job.metadata?.uploadId === "string" ? job.metadata.uploadId : "";
            const parts = Array.isArray(job.metadata?.uploadedParts) ? job.metadata.uploadedParts as Array<{ partNumber: number; etag: string }> : [];
            const expected = Math.ceil((job.file_size_bytes ?? 0) / subtitleUploadLimits.PART_BYTES);
            if (!uploadId || parts.length !== expected || parts.some((p, i) => p.partNumber !== i + 1 || typeof p.etag !== "string")) {
              return safeJson({ error: "Video အပိုင်းအားလုံး မတင်ရသေးပါ။" }, 409);
            }
            const existingObject = await storage.head(job.source_object_key);
            const completed = existingObject?.size === job.file_size_bytes
              ? existingObject
              : await storage.resumeMultipartUpload(job.source_object_key, uploadId).complete(parts);
            const { data: queued, error } = await auth.admin.from("subtitle_jobs").update({
              status: "queued",
              stage: "audio_extraction",
              progress: 0,
              metadata: { ...job.metadata, sourceETag: completed.httpEtag, uploadedParts: parts },
              updated_at: new Date().toISOString(),
            }).eq("id", jobId).eq("user_id", auth.id).eq("status", "uploading").select("id").maybeSingle();
            if (error) throw error;
            if (!queued) {
              await storage.delete(job.source_object_key);
              return safeJson({ error: "Upload ကို ပယ်ဖျက်ထားသောကြောင့် အပြီးသတ်မရပါ။" }, 409);
            }
            return safeJson({ success: true, jobId, status: "queued" }, 200);
          }

          if (action === "audio") {
            const jobId = url.searchParams.get("jobId") ?? "";
            const target = url.searchParams.get("target") ?? "my";
            if (!/^[0-9a-f-]{36}$/i.test(jobId)) return safeJson({ error: "Job ID မမှန်ကန်ပါ။" }, 400);
            if (!["my", "en", "none"].includes(target)) return safeJson({ error: "ဘာသာစကား မမှန်ကန်ပါ။" }, 400);
            const job = await getOwnedSubtitleJob(auth.admin, jobId, auth.id);
            if (!job || job.status !== "queued" || !job.source_object_key) return safeJson({ error: "Video upload မပြီးသေးပါ။" }, 409);
            const contentLength = Number(request.headers.get("content-length") ?? 0);
            if (contentLength > subtitleUploadLimits.MAX_AUDIO_BYTES) return safeJson({ error: "Extracted audio သည် 24MB အောက် ဖြစ်ရပါမည်။" }, 413);
            const bytes = await request.arrayBuffer();
            if (bytes.byteLength < 1024 || bytes.byteLength > subtitleUploadLimits.MAX_AUDIO_BYTES || (contentLength > 0 && bytes.byteLength !== contentLength)) return safeJson({ error: "Audio အရွယ်အစား မကိုက်ညီပါ။" }, 400);
            const audioMime = (request.headers.get("content-type") ?? "audio/webm").split(";")[0].trim().toLowerCase();
            if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"].includes(audioMime)) return safeJson({ error: "Audio format ကို မထောက်ပံ့ပါ။" }, 415);
            const audioExtension = audioMime === "audio/mp4" ? "m4a" : audioMime === "audio/ogg" ? "ogg" : audioMime === "audio/mpeg" ? "mp3" : "webm";
            const audioKey = `subtitle-sources/${auth.id}/${jobId}/audio.${audioExtension}`;
            await storage.put(audioKey, bytes, { httpMetadata: { contentType: audioMime } });
            const { data: processing, error } = await auth.admin.from("subtitle_jobs").update({
              status: "processing",
              stage: "transcription",
              progress: 10,
              target_language: target,
              metadata: { ...job.metadata, audioObjectKey: audioKey, audioMimeType: audioMime },
              last_error: null,
              updated_at: new Date().toISOString(),
            }).eq("id", jobId).eq("user_id", auth.id).eq("status", "queued").select("id").maybeSingle();
            if (error) throw error;
            if (!processing) {
              await storage.delete(audioKey);
              return safeJson({ error: "ဒီ Job ကို ပယ်ဖျက်ထားခြင်း သို့မဟုတ် ပြောင်းလဲထားခြင်းကြောင့် Audio ကို မသိမ်းနိုင်ပါ။" }, 409);
            }
            return safeJson({ success: true, jobId, status: "processing" }, 202);
          }

          if (action === "retry") {
            const body = await request.json() as { jobId?: string };
            const job = body.jobId ? await getOwnedSubtitleJob(auth.admin, body.jobId, auth.id) : null;
            if (!job || job.status !== "failed" || typeof job.metadata?.audioObjectKey !== "string") return safeJson({ error: "ပြန်စမ်းနိုင်သော Job မတွေ့ပါ။" }, 404);
            if (job.retry_count >= 4) return safeJson({ error: "Retry အကြိမ်ရေ ပြည့်သွားပါပြီ။ Audio ကို ပြန်တင်ပါ။" }, 409);
            const { data: retried, error } = await auth.admin.from("subtitle_jobs").update({
              status: "processing", stage: "transcription", progress: 10,
              retry_count: job.retry_count + 1, last_error: null, updated_at: new Date().toISOString(),
            }).eq("id", job.id).eq("user_id", auth.id).eq("status", "failed").select("id").maybeSingle();
            if (error) throw error;
            if (!retried) return safeJson({ error: "ဒီ Job ကို ပြန်စရန် အခြေအနေ မမှန်တော့ပါ။" }, 409);
            return safeJson({ success: true, jobId: job.id }, 202);
          }

          return safeJson({ error: "Unknown action." }, 400);
        } catch (error) {
          console.error("Subtitle job API error", error);
          return safeJson({ error: error instanceof Error ? error.message : "Subtitle Job မအောင်မြင်ပါ။" }, 500);
        }
      },
      PUT: async ({ request }) => {
        try {
          const env = subtitleRuntimeEnv(request);
          const auth = await authenticateSubtitleUser(request, env);
          if (!auth) return safeJson({ error: "အကောင့်ဝင်ထားရန် လိုအပ်ပါသည်။" }, 401);
          const url = new URL(request.url);
          const jobId = url.searchParams.get("jobId") ?? "";
          const partNumber = Number(url.searchParams.get("partNumber"));
          if (!/^[0-9a-f-]{36}$/i.test(jobId) || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > subtitleUploadLimits.MAX_PARTS) {
            return safeJson({ error: "Upload အပိုင်းအချက်အလက် မမှန်ကန်ပါ။" }, 400);
          }
          const job = await getOwnedSubtitleJob(auth.admin, jobId, auth.id);
          if (!job || job.status !== "uploading" || !job.source_object_key) return safeJson({ error: "Upload session မတွေ့ပါ။" }, 404);
          const uploadId = typeof job.metadata?.uploadId === "string" ? job.metadata.uploadId : "";
          if (!uploadId) return safeJson({ error: "Upload session သက်တမ်းကုန်သွားပါပြီ။" }, 410);
          const totalParts = Math.ceil((job.file_size_bytes ?? 0) / subtitleUploadLimits.PART_BYTES);
          if (partNumber > totalParts) return safeJson({ error: "Part number မမှန်ကန်ပါ။" }, 400);
          const expectedBytes = partNumber === totalParts
            ? (job.file_size_bytes ?? 0) - (partNumber - 1) * subtitleUploadLimits.PART_BYTES
            : subtitleUploadLimits.PART_BYTES;
          const bytes = await request.arrayBuffer();
          if (bytes.byteLength !== expectedBytes) return safeJson({ error: "Upload အပိုင်းအရွယ်အစား မကိုက်ညီပါ။" }, 400);
          const uploaded = await subtitleStorage(env).resumeMultipartUpload(job.source_object_key, uploadId).uploadPart(partNumber, bytes);
          const current = Array.isArray(job.metadata?.uploadedParts) ? job.metadata.uploadedParts as Array<{ partNumber: number; etag: string }> : [];
          const updated = [...current.filter((p) => p.partNumber !== partNumber), { partNumber: uploaded.partNumber, etag: uploaded.etag }].sort((a, b) => a.partNumber - b.partNumber);
          const { data: saved, error } = await auth.admin.from("subtitle_jobs").update({
            metadata: { ...job.metadata, uploadedParts: updated },
            progress: Math.min(99, Math.round(updated.length / totalParts * 100)),
            updated_at: new Date().toISOString(),
          }).eq("id", jobId).eq("user_id", auth.id).eq("status", "uploading").select("id").maybeSingle();
          if (error) throw error;
          if (!saved) return safeJson({ error: "Upload session ကို ပယ်ဖျက်ထားပါပြီ။" }, 409);
          return safeJson({ partNumber, etag: uploaded.etag, uploadedParts: updated.length, totalParts }, 200);
        } catch (error) {
          console.error("Subtitle part upload failed", error);
          return safeJson({ error: error instanceof Error ? error.message : "Video အပိုင်းတင်မရပါ။" }, 500);
        }
      },
      DELETE: async ({ request }) => {
        try {
          const env = subtitleRuntimeEnv(request);
          const auth = await authenticateSubtitleUser(request, env);
          if (!auth) return safeJson({ error: "အကောင့်ဝင်ထားရန် လိုအပ်ပါသည်။" }, 401);
          const url = new URL(request.url);
          const jobId = url.searchParams.get("jobId") ?? "";
          if (!/^[0-9a-f-]{36}$/i.test(jobId)) return safeJson({ error: "Job ID မမှန်ကန်ပါ။" }, 400);
          const job = await getOwnedSubtitleJob(auth.admin, jobId, auth.id);
          if (!job) return safeJson({ error: "Job ကို မတွေ့ပါ။" }, 404);
          const { data: cancelled, error: cancelError } = await auth.admin.from("subtitle_jobs").update({
            status: "cancelled", stage: "complete", last_error: null, updated_at: new Date().toISOString(),
          }).eq("id", jobId).eq("user_id", auth.id)
            .in("status", ["uploading", "queued", "processing", "failed"])
            .select("id").maybeSingle();
          if (cancelError) throw cancelError;
          if (!cancelled) return safeJson({ error: "AI က လုပ်ဆောင်နေစဉ် Cancel မလုပ်နိုင်ပါ။ ပြီးသည်အထိ စောင့်ပါ။" }, 409);
          const storage = subtitleStorage(env);
          const uploadId = typeof job.metadata?.uploadId === "string" ? job.metadata.uploadId : "";
          if (job.status === "uploading" && uploadId && job.source_object_key) {
            try { await storage.resumeMultipartUpload(job.source_object_key, uploadId).abort(); } catch { /* Upload may already have expired. */ }
          }
          const keys = [job.source_object_key, typeof job.metadata?.audioObjectKey === "string" ? job.metadata.audioObjectKey : null].filter((key): key is string => Boolean(key));
          if (keys.length) await storage.delete(keys);
          return safeJson({ success: true, jobId }, 200);
        } catch (error) {
          console.error("Subtitle job cancellation failed", error);
          return safeJson({ error: "Job ကို ပယ်ဖျက်၍ မရပါ။" }, 500);
        }
      },
    },
  },
});
