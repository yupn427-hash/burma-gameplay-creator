import { createFileRoute } from "@tanstack/react-router";
import { readSession, saveSession, tiktokEnv, validAccessToken, sanitizeHashtags } from "@/lib/tiktok.server";
import { logError } from "@/lib/structured-log";

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const CHUNK_BYTES = 10 * 1024 * 1024;

export const Route = createFileRoute("/api/tiktok/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const signal = request.signal;
        try {
          const env = tiktokEnv(request);
          const session = await readSession(request);
          if (!session) return Response.json({ error: "TikTok အကောင့်ကို အရင်ချိတ်ဆက်ပါ။" }, { status: 401 });
          const form = await request.formData();
          const file = form.get("video");
          if (!(file instanceof File)) return Response.json({ error: "Video ဖိုင် မတွေ့ပါ။" }, { status: 400 });
          if (!["video/mp4", "video/quicktime", "video/webm"].includes(file.type)) {
            return Response.json({ error: "MP4, MOV သို့မဟုတ် WEBM ဖိုင်သာ တင်နိုင်ပါသည်။" }, { status: 400 });
          }
          if (file.size < 1 || file.size > MAX_VIDEO_BYTES) {
            return Response.json({ error: "Video ဖိုင်သည် 50 MB အောက် ဖြစ်ရပါမည်။" }, { status: 400 });
          }

          const rawHashtags = form.get("hashtags");
          const sanitizedTags = rawHashtags && typeof rawHashtags === "string" ? sanitizeHashtags(rawHashtags) : [];

          const token = await validAccessToken(session.id, session.token, env, signal);
          if (!token.scope.split(",").includes("video.upload")) {
            return Response.json({ error: "TikTok မှ video.upload ခွင့်ပြုချက် မရသေးပါ။ အကောင့်ကို ပြန်ချိတ်ဆက်ပါ။" }, { status: 403 });
          }

          // The declared chunk size must match the actual slices sent below.
          // floor() dropped the final chunk for files whose size was not an exact
          // multiple of 10 MiB, causing incomplete uploads for e.g. 11–19 MiB files.
          const chunkSize = file.size < CHUNK_BYTES ? file.size : CHUNK_BYTES;
          const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
          const initResponse = await fetch("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {
            method: "POST",
            headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify({
              source_info: { source: "FILE_UPLOAD", video_size: file.size, chunk_size: chunkSize, total_chunk_count: totalChunks },
              ...(sanitizedTags.length > 0 ? { title: sanitizedTags.join(" ") } : {}),
            }),
            signal,
          });
          const init = await initResponse.json() as { data?: { publish_id?: string; upload_url?: string }; error?: { code?: string; message?: string } };
          if (!initResponse.ok || init.error?.code !== "ok" || !init.data?.upload_url || !init.data.publish_id) {
            logError("tiktok.upload_init_failed", undefined, { code: init.error?.code });
            return Response.json({ error: init.error?.message ?? "TikTok Upload စတင်၍ မရပါ။" }, { status: 502 });
          }

          for (let index = 0; index < totalChunks; index++) {
            if (signal.aborted) return new Response(null, { status: 499 });
            const start = index * chunkSize;
            const endExclusive = index === totalChunks - 1 ? file.size : start + chunkSize;
            const chunk = await file.slice(start, endExclusive).arrayBuffer();
            const uploadResponse = await fetch(init.data.upload_url, {
              method: "PUT",
              headers: {
                "Content-Type": file.type,
                "Content-Length": String(endExclusive - start),
                "Content-Range": `bytes ${start}-${endExclusive - 1}/${file.size}`,
              },
              body: chunk,
              signal,
            });
            if (!uploadResponse.ok) {
              logError("tiktok.chunk_upload_failed", undefined, { status: uploadResponse.status });
              return Response.json({ error: "TikTok သို့ Video ပို့ရာတွင် မအောင်မြင်ပါ။ ပြန်စမ်းပါ။" }, { status: 502 });
            }
          }
          if (signal.aborted) return new Response(null, { status: 499 });
          await saveSession(session.id, token, env, signal);
          return Response.json({
            success: true,
            publishId: init.data.publish_id,
            message: "Video ကို TikTok Inbox သို့ Draft အဖြစ် ပို့ပြီးပါပြီ။ TikTok App ရှိ Inbox အသိပေးချက်မှ ဝင်ပြီး Edit လုပ်ကာ ကိုယ်တိုင် Post တင်ပါ။",
            hashtags: sanitizedTags,
          });
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          logError("tiktok.upload_error", error);
          return Response.json({ error: error instanceof Error ? error.message : "Upload မအောင်မြင်ပါ။" }, { status: 500 });
        }
      },
    },
  },
});
