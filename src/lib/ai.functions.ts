import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { askJson, schemas } from "./ai.server";

const s = (max = 2000) => z.string().trim().min(1).max(max);
const historySchema = z.array(z.object({ question: s(1000), answer: s(6000) })).max(10).optional();

export const aiIdeas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ game: s(100) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `ဂိမ်း: ${data.game}
မြန်မာ gaming creator အတွက် အရည်အသွေးမြင့် gameplay video idea ၆ ခု ဖန်တီးပါ။
Idea တစ်ခုစီကို ၂-၄ စာကြောင်းဖြင့် ရေးပြီး (၁) ပထမ ၁-၂ စက္ကန့်အတွင်း တိကျသော Hook စာသား၊ (၂) ရိုက်ကူး/ရွေးချယ်ရမည့် gameplay moment၊ (၃) အဆုံး payoff သို့မဟုတ် twist၊ (၄) editing သို့မဟုတ် on-screen text အကြံပြုချက် ပါဝင်စေပါ။
၆ ခုလုံး concept မတူရပါ (ဥပမာ skill showcase၊ funny fail၊ challenge၊ tutorial၊ clutch၊ audience choice)။ ဂိမ်းအကြောင်း မသေချာသည့် feature မဖန်တီးပါနှင့်။ Beginner လည်း လက်တွေ့လုပ်နိုင်စေပါ။`,
    "ideas",
    schemas.list
  )).items);

export const aiCaption = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ topic: s(500), tone: s(30) }).parse(d))
  .handler(async ({ data }) => askJson<{ captions: string[]; hashtags: string[] }>(
    `Video အကြောင်းအရာ: "${data.topic}"
လိုချင်သော tone: ${data.tone}
မြန်မာ gaming audience အတွက် caption ၃ မျိုးရေးပါ။
၁။ Scroll ရပ်စေမည့် သဘာဝကျသော Hook။
၂။ ဂိမ်းအကြောင်းနှင့် ကိုက်ညီသော ဟာသ/ပေါ့ပေါ့ပါးပါးပုံစံ။
၃။ Comment ရေးချင်စေသည့် သီးခြားမေးခွန်း သို့မဟုတ် CTA။
Caption တစ်ခုစီတိုတို၊ ဖတ်ရလွယ်ပြီး အချင်းချင်း မတူရပါ။ အကြောင်းအရာထဲ မပါသည့် kill၊ rank၊ win စသည်တို့ကို မဖန်တီးပါနှင့်။ Emoji ကို အနည်းငယ်သာသုံးပါ။
သက်ဆိုင်ရာ hashtag ၈ ခုသာပေးပါ။ Burmese/English ကို သဘာဝကျစွာရောစပ်ပြီး # ဖြင့်စပါ။ Generic tag များကို များများမသုံးပါနှင့်။`,
    "caption",
    schemas.caption
  ));

export const aiEditing = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ q: s(), history: historySchema }).parse(d))
  .handler(async ({ data }) => {
    const context = (data.history ?? []).slice(-10).map((item, index) => ({
      turn: index + 1,
      user_question: item.question,
      assistant_answer: item.answer,
    }));
    return (await askJson<{ answer: string }>(
      `သင်သည် မြန်မာ gaming creator ၏ editing နည်းပြဖြစ်သည်။
ယခင်မေး/ဖြေမှတ်တမ်း (မရှိပါက []): ${JSON.stringify(context)}
ယခုမေးခွန်း: "${data.q}"

ယခင်အကြောင်းအရာကို ဆက်စပ်အသုံးပြုပြီး ယခုမေးခွန်းကို အဓိကထားဖြေပါ။ "အဲဒါကို ဘယ်လိုလုပ်မလဲ"၊ "နောက်တစ်ဆင့်?"၊ "ပိုကောင်းအောင်ပြင်ပေး" ကဲ့သို့ follow-up ဖြစ်ပါက ရှေ့ context ကို အသုံးပြုပါ။ မေးခွန်းအသစ်ဖြစ်ပါက မသက်ဆိုင်သော history ကို မဆွဲထည့်ပါနှင့်။ User က ယခင်အဖြေမှား/မပြည့်စုံကြောင်းပြောပါက ခုခံမနေဘဲ ပြင်ဆင်ပါ။ ယခင်အဖြေကို အလွတ်ထပ်မပေးပါနှင့်။
အဖြေစည်းမျဉ်း: ပထမစာကြောင်းတွင် တိုက်ရိုက်အဖြေ။ လိုအပ်ပါက app ထဲလုပ်ရမည့်အဆင့်များကို နံပါတ်စဉ်ဖြင့်ရေးပါ။ သင့်တော်သည့် setting၊ duration၊ transition၊ sound၊ text သို့မဟုတ် effect ကို ဥပမာဖြင့်ရှင်းပြပါ။ ဘာကြောင့်ရွေးသင့်သည်ကို အတိုချုံးဖော်ပြပါ။ App version အလိုက် menu ကွဲနိုင်ကြောင်း သတိပေးပြီး မသေချာသော button/menu မဖန်တီးပါနှင့်။ Beginner နားလည်နိုင်သော မြန်မာလို ရှင်းလင်းစွာရေးပါ။ 16:9 landscape ကို ထိန်းသိမ်းပါ။`,
      "answer",
      schemas.answer
    )).answer;
  });

export const aiGrowth = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ goal: s(200) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `မြန်မာနိုင်ငံရှိ gaming creator ၏ လက်ရှိပန်းတိုင်: "${data.goal}"
အကောင်အထည်ဖော်နိုင်သော growth experiment ၆ ခု ရေးပါ။ တစ်ခုစီတွင် (၁) လုပ်ရမည့် action၊ (၂) ဘာကြောင့် အကျိုးရှိနိုင်သလဲ၊ (၃) ၁-၂ ပတ်အတွင်း ဘယ် metric ကို နှိုင်းယှဉ်မလဲ ပါဝင်ရမည်။
Hook၊ retention၊ series format၊ comment/community၊ posting consistency၊ content analytics တို့ထဲမှ ပန်းတိုင်နှင့် အကိုက်ညီဆုံးကို ရွေးပါ။ တစ်ပုံစံတည်းသော အကြံပြုချက်များ မပေးပါနှင့်။ အချက်အလက်မရှိဘဲ account ကို အောင်မြင်/မအောင်မြင်ဟု မဆုံးဖြတ်ပါနှင့်။ Views/followers ကို အာမမခံပါနှင့်။ Bot၊ fake engagement၊ spam မညွှန်ကြားပါနှင့်။`,
    "growth",
    schemas.list
  )).items);
