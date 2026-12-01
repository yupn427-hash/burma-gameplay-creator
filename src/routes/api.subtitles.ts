import { createFileRoute } from "@tanstack/react-router";
import { askJson } from "@/lib/ai.server";
import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "@/lib/ai-rate-limit";

type RuntimeEnv = { GROQ_API_KEY?: string; TIKTOK_SESSIONS?: AiRateLimitStore };
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: RuntimeEnv } } };
type Segment = { start: number; end: number; text: string };

const translationSchema = {
  type: "object",
  properties: { translations: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 60 } },
  required: ["translations"],
  additionalProperties: false,
};

export const Route = createFileRoute("/api/subtitles")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const env = (request as RuntimeRequest).runtime?.cloudflare?.env;
          const localEnv = typeof process !== "undefined" ? process.env : {};
          const apiKey = env?.GROQ_API_KEY ?? localEnv.GROQ_API_KEY ?? "";
          if (!apiKey) return Response.json({ error: "GROQ_API_KEY မသတ်မှတ်ရသေးပါ။ Cloudflare Worker Secret ထဲမှာ ထည့်ပါ။" }, { status: 503 });

          const form = await request.formData();
          const audio = form.get("audio");
          const target = form.get("target");
          if (!(audio instanceof File) || audio.size < 1024) return Response.json({ error: "အသံဖိုင် မရရှိပါ။ Video ကို ပြန်ဖွင့်ပြီး အသံဖမ်းပါ။" }, { status: 400 });
          if (audio.size > 24 * 1024 * 1024) return Response.json({ error: "အသံဖိုင် 24 MB ကျော်နေပါတယ်။ Video ကို အပိုင်းခွဲပြီး ပြန်လုပ်ပါ။" }, { status: 413 });
          const targetLanguage = target === "my" || target === "en" ? target : "none";

          // One processing attempt is counted per submitted subtitle job. Retries consume the same daily budget.
          await enforceAnonymousAiRateLimit(request, env?.TIKTOK_SESSIONS, { minuteLimit: 3, dailyLimit: 5 });
          const upstream = new FormData();
          upstream.append("file", audio, audio.name || "video-audio.webm");
          upstream.append("model", "whisper-large-v3-turbo");
          upstream.append("response_format", "verbose_json");
          upstream.append("timestamp_granularities[]", "segment");
          upstream.append("temperature", "0");

          const groq = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}` },
            body: upstream,
            signal: request.signal,
          });
          if (!groq.ok) {
            const detail = await groq.text();
            console.error("Groq subtitle transcription failed", { status: groq.status, detail: detail.slice(0, 500) });
            return Response.json({ error: groq.status === 413 ? "Groq က အသံဖိုင်အရွယ်အစားကို လက်မခံပါ။" : groq.status === 429 ? "Groq Free Tier limit ပြည့်နေပါတယ်။ ခဏနားပြီး ပြန်စမ်းပါ။" : "အသံမှ စာသားထုတ်ယူမှု မအောင်မြင်ပါ။ API Key နဲ့ Free Tier ကို စစ်ဆေးပါ။" }, { status: groq.status === 429 ? 429 : 502 });
          }
          const data = await groq.json() as { text?: string; segments?: Array<{ start?: number; end?: number; text?: string }> };
          const segments: Segment[] = (data.segments ?? [])
            .filter((s) => typeof s.start === "number" && typeof s.end === "number" && typeof s.text === "string" && s.text.trim())
            .slice(0, 600)
            .map((s) => ({ start: Math.max(0, s.start!), end: Math.max(s.start!, s.end!), text: s.text!.trim() }));
          if (!segments.length && data.text?.trim()) segments.push({ start: 0, end: 5, text: data.text.trim() });
          if (!segments.length) return Response.json({ error: "အသံထဲက စကားပြောကို မတွေ့ရှိပါ။" }, { status: 422 });

          if (targetLanguage !== "none") {
            const translatedLines: string[] = [];
            for (let offset = 0; offset < segments.length; offset += 60) {
              const batch = segments.slice(offset, offset + 60);
              const translated = await askJson<{ translations: string[] }>(
                `Translate these timed subtitle lines into ${targetLanguage === "my" ? "natural, concise Burmese" : "natural, concise English"}. Keep meaning, names, game terms and line order. Do not add explanations. Return exactly one translated string for each numbered line.\\n\\n${batch.map((s, i) => `${i + 1}. ${s.text}`).join("\\n")}`,
                "subtitle-translation",
                translationSchema,
                { language: targetLanguage, signal: request.signal, cacheTtlSeconds: 0 },
              );
              if (translated.translations.length !== batch.length) {
                return Response.json({ error: "ဘာသာပြန်စာကြောင်းအရေအတွက် မကိုက်ညီပါ။ ပြန်ကြိုးစားပါ။" }, { status: 502 });
              }
              translatedLines.push(...translated.translations);
            }
            segments.forEach((segment, index) => { segment.text = translatedLines[index] || segment.text; });
          }

          return Response.json({ segments, sourceText: data.text ?? "" }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          console.error("Subtitle processing failed", error);
          const message = error instanceof Error ? error.message : "Subtitle ပြုလုပ်ရာတွင် အမှားဖြစ်နေပါတယ်။";
          const isRateLimited = /အသုံးပြုမှုများလွန်း|အသုံးပြုခွင့် ပြည့်/.test(message);
          return Response.json({ error: message }, { status: isRateLimited ? 429 : 500 });
        }
      },
    },
  },
});
