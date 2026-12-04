import { createFileRoute } from "@tanstack/react-router";
import { askJson } from "@/lib/ai.server";
import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "@/lib/ai-rate-limit";
import { extractGeminiAudioBase64 } from "@/lib/voiceover-audio";

type RuntimeEnv = { GEMINI_API_KEY?: string; TIKTOK_SESSIONS?: AiRateLimitStore };
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: RuntimeEnv } } };

function getGeminiKey(request: Request) {
  const runtimeEnv = (request as RuntimeRequest).runtime?.cloudflare?.env;
  const localEnv = typeof process !== "undefined" ? process.env : {};
  return runtimeEnv?.GEMINI_API_KEY ?? localEnv.GEMINI_API_KEY ?? "";
}

const scriptSchema = {
  type: "object",
  properties: { script: { type: "string", minLength: 80, maxLength: 6000 } },
  required: ["script"],
  additionalProperties: false,
};

const VOICES = new Set(["Kore", "Puck", "Zephyr", "Aoede", "Fenrir", "Charon"]);
const STYLES = new Set(["energetic gaming narrator", "calm and clear storyteller", "excited esports commentator", "friendly conversational creator"]);

export const Route = createFileRoute("/api/voiceover")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const declaredLength = Number(request.headers.get("content-length") ?? 0);
          if (Number.isFinite(declaredLength) && declaredLength > 64_000) {
            return Response.json({ error: "Request အရွယ်အစား အလွန်ကြီးနေပါသည်။" }, { status: 413 });
          }
          const requestText = await request.text();
          if (requestText.length > 64_000) {
            return Response.json({ error: "Request အရွယ်အစား အလွန်ကြီးနေပါသည်။" }, { status: 413 });
          }
          const rawBody: unknown = requestText ? JSON.parse(requestText) as unknown : null;
          if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
            return Response.json({ error: "Request ပုံစံ မမှန်ကန်ပါ။" }, { status: 400 });
          }
          const body = rawBody as { action?: string; prompt?: string; text?: string; language?: string; voice?: string; style?: string; length?: string };
          const action = body.action;
          const language = body.language === "en" ? "en" : body.language === "mixed" ? "mixed" : "my";
          const runtimeEnv = (request as RuntimeRequest).runtime?.cloudflare?.env;
          if (action === "script") {
            const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
            if (prompt.length < 5 || prompt.length > 1200) return Response.json({ error: "Prompt ကို စာလုံး ၅ မှ ၁၂၀၀ အတွင်း ထည့်ပါ။" }, { status: 400 });
            // askJson() applies the shared anonymous AI rate limit for this logical request.
            // Do not count it again here; TTS below has its own single rate-limit check.
            const length = body.length === "short" ? "short" : body.length === "long" ? "long" : "standard";
            const duration = length === "short"
              ? "30-45 seconds (about 70-110 English words)"
              : length === "long"
                ? "2-3 minutes (about 280-400 English words)"
                : "60-90 seconds (about 140-200 English words)";
            const result = await askJson<{ script: string }>(
              `Write a FULL, detailed, ready-to-record gaming voice-over script based only on this creator brief: "${prompt}". Language: ${language === "my" ? "natural spoken Burmese" : language === "en" ? "natural spoken English" : "natural Burmese-English code-switching, matching the prompt"}. Target spoken duration: ${duration}; for Burmese or mixed-language scripts, write enough natural spoken content to fill the same duration rather than mechanically counting English words. This is a narration script, NOT a summary. Expand the brief into a complete spoken story with an engaging hook, context/setup, several specific explanatory or storytelling beats, transitions, a satisfying payoff, and a memorable closing/call to action when appropriate. Include useful detail and natural conversational phrasing; do not compress the subject into a few sentences, use bullet points, or add headings/stage directions. Never pad by repeating the same idea. Do not invent game-specific facts or claim unseen gameplay events; if the brief lacks facts, keep details general rather than making them up. Return only the complete script in the required JSON schema.`,
              "voiceover-script",
              scriptSchema,
              { language: language === "en" ? "en" : "my", signal: request.signal, cacheTtlSeconds: 0 },
            );
            return Response.json({ script: result.script }, { headers: { "Cache-Control": "no-store" } });
          }

          if (action !== "speak") return Response.json({ error: "မမှန်ကန်သော လုပ်ဆောင်ချက်ဖြစ်သည်။" }, { status: 400 });
          const text = typeof body.text === "string" ? body.text.trim() : "";
          if (text.length < 2 || text.length > 6000) return Response.json({ error: "အသံဖတ်မည့်စာသားကို စာလုံး ၂ မှ ၆၀၀၀ အတွင်း ထည့်ပါ။" }, { status: 400 });
          const voice = typeof body.voice === "string" && VOICES.has(body.voice) ? body.voice : "Kore";
          const style = typeof body.style === "string" && STYLES.has(body.style) ? body.style : "energetic gaming narrator";
          const apiKey = getGeminiKey(request);
          if (!apiKey) return Response.json({ error: "Gemini API Key မရှိသေးပါ။ Cloudflare Worker Secret ထဲမှာ GEMINI_API_KEY ကို သတ်မှတ်ပါ။" }, { status: 503 });
          await enforceAnonymousAiRateLimit(request, runtimeEnv?.TIKTOK_SESSIONS);

          const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              model: "gemini-3.8-flash-tts",
              input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }] }],
              response_format: { type: "audio", mime_type: "audio/wav" },
              generation_config: { speech_config: [{ voice }] },
            }),
            signal: request.signal,
          });
          const responseText = await response.text();
          let payload: unknown = null;
          if (responseText.length <= 24_000_000) {
            try {
              payload = responseText ? JSON.parse(responseText) as unknown : null;
            } catch {
              payload = null;
            }
          }
          if (!response.ok) {
            // Never log request text, API keys, or untrusted upstream error bodies.
            console.error("Gemini TTS request failed", { status: response.status });
            return Response.json({ error: response.status === 429 ? "TTS Free Tier အသုံးပြုမှု ကန့်သတ်ချက် ပြည့်နေပါသည်။ ခဏစောင့်ပြီး ထပ်စမ်းပါ။" : response.status === 401 || response.status === 403 ? "Gemini API ချိတ်ဆက်ခွင့် မရပါ။ Server Secret ကို စစ်ဆေးရန် လိုအပ်ပါသည်။" : "အသံထုတ်မရပါ။ Gemini TTS API ကို စစ်ဆေးပါ။" }, { status: response.status === 429 ? 429 : 502 });
          }
          const audioBase64 = extractGeminiAudioBase64(payload);
          if (!audioBase64) return Response.json({ error: "Gemini မှ မှန်ကန်သော WAV အသံဖိုင် မရရှိပါ။ ထပ်စမ်းကြည့်ပါ။" }, { status: 502 });
          return Response.json({ audioBase64, mimeType: "audio/wav", fileName: "burma-gameplay-voiceover.wav" }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          if (error instanceof SyntaxError) return Response.json({ error: "Request JSON ပုံစံ မမှန်ကန်ပါ။" }, { status: 400 });
          if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          const message = error instanceof Error ? error.message : "Unknown error";
          console.error("Voice-over route failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
          const rateLimited = /ခဏအတွင်း AI အသုံးပြုမှုများလွန်း|နေ့စဉ် AI အသုံးပြုခွင့် ပြည့်/.test(message);
          const rateLimitUnavailable = /AI လုံခြုံရေးစနစ်ကို မရရှိနိုင်/.test(message);
          return Response.json(
            { error: rateLimited ? message : "လုပ်ဆောင်၍ မရပါ။ ခဏစောင့်ပြီး ထပ်စမ်းကြည့်ပါ။" },
            { status: rateLimited ? 429 : rateLimitUnavailable ? 503 : 500 },
          );
        }
      },
    },
  },
});
