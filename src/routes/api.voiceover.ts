import { createFileRoute } from "@tanstack/react-router";
import { askJson } from "@/lib/ai.server";

const scriptSchema = {
  type: "object",
  properties: { script: { type: "string", minLength: 80, maxLength: 6000 } },
  required: ["script"],
  additionalProperties: false,
};

export const Route = createFileRoute("/api/voiceover")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          let body: { action?: string; prompt?: string; text?: string; language?: string; voice?: string; style?: string; length?: string };
          try {
            const parsed: unknown = await request.json();
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
              return Response.json({ error: "Request JSON မှာ Object ပုံစံဖြစ်ရပါမယ်။" }, { status: 400 });
            }
            body = parsed as typeof body;
          } catch {
            return Response.json({ error: "Request JSON မမှန်ကန်ပါ။ ပြန်စစ်ပြီး ထပ်ကြိုးစားပါ။" }, { status: 400 });
          }
          const action = body.action;
          const language = body.language === "en" ? "en" : body.language === "mixed" ? "mixed" : "my";
          if (action === "script") {
            const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
            if (prompt.length < 5 || prompt.length > 1200) return Response.json({ error: "Prompt ကို စာလုံး ၅ မှ ၁၂၀၀ အတွင်း ထည့်ပါ။" }, { status: 400 });
            // askJson() enforces the shared anonymous AI limit once per logical request.
            // Do not charge this route separately or one script request is counted twice.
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
          // Do not call Gemini or an unverified paid provider. Enable speech generation
          // only after a Burmese-capable, $0 provider has been verified and configured.
          return Response.json(
            { error: "Gemini မသုံးသော အခမဲ့ TTS Engine ကို စမ်းသပ်အတည်ပြုပြီး မချိတ်ဆက်ရသေးပါ။ လက်ရှိတွင် Script ဖန်တီးခြင်းကိုသာ အသုံးပြုနိုင်ပါသည်။" },
            { status: 503 },
          );
        } catch (error) {
          if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) return new Response(null, { status: 499 });
          const message = error instanceof Error ? error.message : "Unknown error";
          console.error("Voice-over route failed", message);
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
