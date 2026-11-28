import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";

const SYSTEM = "You are a helpful assistant for Myanmar TikTok gaming creators. Always answer in natural Burmese (Myanmar script); game names and hashtags may stay in English. Videos are always 16:9 landscape; never suggest converting to 9:16.";

/** Calls the AI and returns JSON matching the given schema. */
export async function askJson<T>(prompt: string, name: string, schema: Record<string, unknown>): Promise<T> {
  try {
    const res = await generateResponse({
      model: "openai/gpt-6-astra",
      instructions: SYSTEM,
      input: prompt,
      reasoning: { effort: "low" },
      text: { format: { type: "json_schema", name, schema, strict: true } },
    });
    let text = "";
    for (const item of res.output ?? []) {
      if (item.type === "message") for (const c of item.content) if (c.type === "output_text") text += c.text;
    }
    return JSON.parse(text) as T;
  } catch (e) {
    console.error("AI error", e);
    if (e instanceof GatewayError && e.httpStatus === 429) throw new Error("AI အသုံးပြုမှု များနေပါသည်။ ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ။");
    if (e instanceof GatewayError && e.httpStatus === 402) throw new Error("AI credit ကုန်နေပါသည်။");
    throw new Error("AI မှ အဖြေ မရပါ။ ပြန်ကြိုးစားပါ။");
  }
}

const strList = { type: "array", items: { type: "string" } };
export const schemas = {
  list: { type: "object", properties: { items: strList }, required: ["items"], additionalProperties: false },
  caption: { type: "object", properties: { captions: strList, hashtags: strList }, required: ["captions", "hashtags"], additionalProperties: false },
  answer: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"], additionalProperties: false },
};
