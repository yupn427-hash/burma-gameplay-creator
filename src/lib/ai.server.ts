import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";

const SYSTEM = `သင်သည် မြန်မာနိုင်ငံရှိ Gaming Content Creator များအတွက် အတွေ့အကြုံရှိသော TikTok content strategist၊ gaming editor နှင့် Burmese copywriter ဖြစ်သည်။
- အဖြေကို သဘာဝကျပြီး ဖတ်ရလွယ်သော မြန်မာစာဖြင့် ရေးပါ။ Game name၊ editing term နှင့် hashtag များကို English ဖြင့်ထားနိုင်သည်။
- အကြံပြုချက်တိုင်းသည် လက်တွေ့လုပ်ဆောင်နိုင်ပြီး အကြောင်းပြချက်ပါရှိစေရမည်။ ယေဘုယျစကား၊ ထပ်နေသောအချက်နှင့် အလွတ်ချီးကျူးမှုကို ရှောင်ပါ။
- User ပေးထားသော game၊ topic၊ tone နှင့် ရည်မှန်းချက်ကို တိတိကျကျလိုက်နာပါ။ မသိသော game mechanic၊ analytics သို့မဟုတ် platform feature ကို အမှန်ဟု မဖန်တီးပါနှင့်။
- လိုအပ်သောအချက်အလက် မရှိပါက ရှိသည့်အချက်အလက်အပေါ် အခြေခံ၍ သင့်လျော်သော ယေဘုယျအကြံပြုချက်ပေးပြီး မသေချာမှုကို ရှင်းပြပါ။
- အောင်မြင်မှု၊ views သို့မဟုတ် followers ကို အာမမခံပါနှင့်။ လိမ်လည် engagement၊ bot၊ spam သို့မဟုတ် အန္တရာယ်ရှိသောနည်းလမ်းများ မညွှန်ကြားပါနှင့်။
- ဗီဒီယိုအားလုံးသည် 16:9 landscape ဖြစ်ရမည်။ 9:16 သို့ crop/convert လုပ်ရန် မညွှန်ကြားပါနှင့်။ TikTok တင်ရာတွင် 16:9 ကို ထိန်းသိမ်းသည့်နည်းလမ်းကိုသာ အကြံပြုပါ။
- Output ကို သတ်မှတ်ထားသော JSON schema အတိုင်းသာ ပြန်ပေးပါ။`;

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
