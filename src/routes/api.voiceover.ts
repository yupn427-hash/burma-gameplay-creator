import { createFileRoute } from "@tanstack/react-router";
import { askJson } from "@/lib/ai.server";
import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "@/lib/ai-rate-limit";

type RuntimeEnv = { GEMINI_API_KEY?: string; TIKTOK_SESSIONS?: AiRateLimitStore };
type RuntimeRequest = Request & { runtime?: { cloudflare?: { env?: RuntimeEnv } } };

function getGeminiKey(request: Request) {
  const runtimeEnv = (request as RuntimeRequest).runtime?.cloudflare?.env;
  const localEnv = typeof process !== "undefined" ? process.env : {};
  return runtimeEnv?.GEMINI_API_KEY ?? localEnv.GEMINI_API_KEY ?? "";
}

const scriptSchema = {
  type: "object",
  properties: { script: { type: "string", minLength: 20, maxLength: 4000 } },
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
          const body = await request.json() as { action?: string; prompt?: string; text?: string; language?: string; voice?: string; style?: string };
          const action = body.action;
          const language = body.language === "en" ? "en" : body.language === "mixed" ? "mixed" : "my";
          if (action === "script") {
            const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
            if (prompt.length < 5 || prompt.length > 1200) return Response.json({ error: "Prompt ကို စာလုံး ၅ မှ ၁၂၀၀ အတွင်း ထည့်ပါ။" }, { status: 400 });
            const result = await askJson<{ script: string }>(
              `Write one natural, ready-to-record gaming voice-over script based only on this creator brief: "${prompt}". Language: ${language === "my" ? "natural Burmese" : language === "en" ? "natural English" : "natural Burmese-English code-switching, matching the prompt"}. Target about 30-45 seconds. Use a strong opening, clear middle, and short closing. Do not invent game-specific facts or claim unseen gameplay events. Return only the script in the required JSON schema.`,
              "voiceover-script",
              scriptSchema,
              { language: language === "en" ? "en" : "my", signal: request.signal, cacheTtlSeconds: 0 },
            );
            return Response.json({ script: result.script }, { headers: { "Cache-Control": "no-store" } });
          }

          if (action !== "speak") return Response.json({ error: "မမှန်ကန်သော လုပ်ဆောင်ချက်ဖြစ်သည်။" }, { status: 400 });
          const text = typeof body.text === "string" ? body.text.trim() : "";
          if (text.length < 2 || text.length > 2400) return Response.json({ error: "အသံဖတ်မည့်စာသားကို စာလုံး ၂ မှ ၂၄၀၀ အတွင်း ထည့်ပါ။" }, { status: 400 });
          const voice = typeof body.voice === "string" && VOICES.has(body.voice) ? body.voice : "Kore";
          const style = typeof body.style === "string" && STYLES.has(body.style) ? body.style : "energetic gaming narrator";
          const runtimeEnv = (request as RuntimeRequest).runtime?.cloudflare?.env;
          await enforceAnonymousAiRateLimit(request, runtimeEnv?.TIKTOK_SESSIONS);
          const apiKey = getGeminiKey(request);
          if (!apiKey) return Response.json({ error: "Gemini API Key မရှိသေးပါ။ Cloudflare Worker Secret ထဲမှာ GEMINI_API_KEY ကို သတ်မှတ်ပါ။" }, { status: 503 });

          const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              model: "gemini-3.8-flash-tts",
              input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }] }],
              response_format: { type: "audio" },
              generation_config: { speech_config: [{ voice }] },
            }),
            signal: request.signal,
          });
          const payload = await response.json() as {
            steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }>;
            error?: { message?: string };
          };
          if (!response.ok) {
            console.error("Gemini TTS request failed", { status: response.status, message: payload.error?.message });
            return Response.json({ error: response.status === 429 ? "TTS Free Tier အသုံးပြုမှု ကန့်သတ်ချက် ပြည့်နေပါသည်။ ခဏစောင့်ပြီး ထပ်စမ်းပါ။" : "အသံထုတ်မရပါ။ Gemini TTS API နှင့် Secret ကို စစ်ဆေးပါ။" }, { status: response.status === 429 ? 429 : 502 });
          }
          const audioBase64 = payload.steps?.flatMap((step) => step.type === "model_output" ? (step.content ?? []) : []).filter((part) => part.type === "audio" && typeof part.data === "string").at(-1)?.data;
          if (!audioBase64) return Response.json({ error: "Gemini မှ အသံဖိုင် မရရှိပါ။ ထပ်စမ်းကြည့်ပါ။" }, { status: 502 });
          return Response.json({ audioBase64, mimeType: "audio/wav", fileName: "burma-gameplay-voiceover.wav" }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          console.error("Voice-over route failed", error instanceof Error ? error.message : "Unknown error");
          return Response.json({ error: "လုပ်ဆောင်၍ မရပါ။ ခဏစောင့်ပြီး ထပ်စမ်းကြည့်ပါ။" }, { status: 500 });
        }
      },
    },
  },
});
