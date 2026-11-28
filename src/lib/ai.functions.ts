import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { askJson, schemas } from "./ai.server";

const s = (max = 2000) => z.string().trim().min(1).max(max);

export const aiIdeas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ game: s(100) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `မြန်မာ TikTok gaming creator တစ်ယောက်အတွက် ${data.game} ဂိမ်းကို အခြေခံပြီး မတူညီသော video idea ၆ ခု ဖန်တီးပါ။
Idea တစ်ခုစီတွင် (၁) စိတ်ဝင်စားစေမည့် ပထမ ၂ စက္ကန့် Hook၊ (၂) ဘာ gameplay moment ကို ရိုက်/ရွေးရမည်၊ (၃) အဓိက payoff သို့မဟုတ် twist၊ (၄) editing သို့မဟုတ် on-screen text အကြံပြုချက် ပါဝင်စေပါ။
Idea များသည် တစ်ခုနှင့်တစ်ခု မတူရပါ။ Beginner တစ်ယောက် ဖန်တီးနိုင်ရမည်။ ဂိမ်း၏ မသေချာသော feature များကို မဖန်တီးပါနှင့်။ Idea တစ်ခုစီကို မြန်မာလို ၂-၄ စာကြောင်းဖြင့် ရေးပါ။`,
    "ideas",
    schemas.list
  )).items);

export const aiCaption = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ topic: s(500), tone: s(30) }).parse(d))
  .handler(async ({ data }) => askJson<{ captions: string[]; hashtags: string[] }>(
    `Gaming video အကြောင်းအရာ: "${data.topic}"
လိုချင်သော tone: ${data.tone}

မြန်မာ TikTok ပရိသတ်အတွက် Caption ၃ မျိုးရေးပါ။
- Caption ၁: စိတ်လှုပ်ရှားစေသော Hook ပုံစံ
- Caption ၂: သဘာဝကျသော ဟာသ/ပေါ့ပေါ့ပါးပါး ပုံစံ
- Caption ၃: Comment ရေးချင်လာစေသော မေးခွန်း သို့မဟုတ် CTA ပုံစံ
ရွေးထားသော tone ကို အဓိကလိုက်နာပြီး မတူညီသော စာသားများဖြစ်စေပါ။ အကြောင်းအရာနှင့် မဆိုင်သော အချက်အလက် မထည့်ပါနှင့်။ Emoji ကို သင့်တင့်စွာသုံးပါ။ Caption တစ်ခုစီကို တိုတို၊ သဘာဝကျပြီး copy/paste လုပ်နိုင်အောင်ရေးပါ။
ထို့အပြင် video အကြောင်းအရာနှင့် ကိုက်ညီသော hashtag ၈ ခု ပေးပါ။ Burmese နှင့် English ကို သင့်တင့်စွာရောစပ်ပြီး တစ်ခုစီကို # ဖြင့်စပါ။ Generic hashtag များကို အလွန်အကျွံမသုံးပါနှင့်။`,
    "caption",
    schemas.caption
  ));

export const aiEditing = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ q: s() }).parse(d))
  .handler(async ({ data }) => (await askJson<{ answer: string }>(
    `မြန်မာ gaming creator တစ်ယောက်က video editing ဆိုင်ရာ မေးခွန်း မေးထားသည်။
မေးခွန်း: "${data.q}"

Beginner နားလည်နိုင်သော မြန်မာလို လက်တွေ့ကျသည့် အဖြေတစ်ခု ပေးပါ။
လိုအပ်သလို အောက်ပါပုံစံကို အသုံးပြုပါ။
1. အရင်ဆုံး လုပ်ရမည့်အရာ
2. ဖုန်း သို့မဟုတ် editing app ထဲတွင် လုပ်ဆောင်ရမည့် အဆင့်များကို အစဉ်လိုက်
3. သင့်တော်သော duration၊ transition၊ sound၊ text သို့မဟုတ် effect ဥပမာ
4. ရှောင်သင့်သော အမှားများ
5. နောက်ဆုံး စစ်ဆေးရန် checklist

မေးခွန်းနှင့် မသက်ဆိုင်သောအပိုင်းများကို မဖြည့်ပါနှင့်။ App version အလိုက် menu နာမည်ကွဲနိုင်ပါက သတိပေးပါ။ မသေချာသော button သို့မဟုတ် feature ကို အတိအကျရှိသည်ဟု မပြောပါနှင့်။ 16:9 landscape ကို ထိန်းသိမ်းပါ။`,
    "answer",
    schemas.answer
  )).answer);

export const aiGrowth = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ goal: s(200) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(
    `မြန်မာနိုင်ငံရှိ gaming TikTok creator တစ်ယောက်၏ ရည်မှန်းချက်မှာ "${data.goal}" ဖြစ်သည်။
လက်တွေ့စမ်းသပ်နိုင်သော အကြံပြုချက် ၆ ခု ပေးပါ။ အကြံပြုချက်တစ်ခုစီတွင် လုပ်ဆောင်ရမည့်အရာ၊ ဘာကြောင့်အသုံးဝင်နိုင်သည်၊ ဘယ်လိုတိုင်းတာ/စမ်းသပ်မည် ဆိုသည်တို့ကို တိုတိုရှင်းရှင်း ထည့်ပါ။
Gaming niche နှင့် မြန်မာပရိသတ်ကို ထည့်စဉ်းစားပါ။ Content consistency၊ opening hook၊ audience interaction၊ series format နှင့် analytics မှ သင်ယူခြင်းတို့ကို လိုအပ်သလို ထည့်သွင်းပါ။ အားလုံးကို တစ်ပုံစံတည်းမရေးပါနှင့်။ Views သို့မဟုတ် followers တိုးမည်ဟု အာမမခံပါနှင့်။ Bot၊ fake engagement၊ spam မညွှန်ကြားပါနှင့်။`,
    "growth",
    schemas.list
  )).items);
