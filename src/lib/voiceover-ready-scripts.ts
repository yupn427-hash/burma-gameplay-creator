// Ready-to-use Burmese voice-over scripts, generated locally from verified
// hero data (no AI call, so no invented skill effects). Each of the five
// hero templates gets three variants: short, standard and detailed.

export type ReadyScriptHero = {
  hero: string;
  role: string;
  skills: { name: string; type: string }[];
  build: string[];
  counters: string[];
  threats: string[];
};

export type ReadyScript = {
  id: string;
  titleMy: string;
  titleEn: string;
  script: string;
};

const skillList = (hero: ReadyScriptHero) =>
  hero.skills.map((skill) => `${skill.type} ${skill.name}`).join("၊ ");

const roleOf = (hero: ReadyScriptHero) => hero.role || "Hero";

function breakdown(hero: ReadyScriptHero): ReadyScript[] {
  const h = hero.hero;
  return [
    {
      id: "breakdown-short", titleMy: "အတို · မိတ်ဆက်", titleEn: "Short intro",
      script: `${h} က ${roleOf(hero)} အဖြစ် ကစားရတဲ့ Hero တစ်ယောက်ပါ။ Skill တွေကတော့ ${skillList(hero)} တို့ဖြစ်ပါတယ်။ ဒီ Hero ကို ကျွမ်းကျင်ချင်ရင် Skill တစ်ခုချင်းစီရဲ့ အသုံးဝင်ပုံကို အရင် နားလည်ဖို့ လိုပါတယ်။ ပြီးရင် နေရာယူမှန်မှန်နဲ့ အသင်းနဲ့အတူ ကစားပါ။`,
    },
    {
      id: "breakdown-standard", titleMy: "အလယ် · အပြည့်အစုံ", titleEn: "Standard guide",
      script: `ဒီနေ့မှာတော့ ${h} အကြောင်းကို လေ့လာကြည့်ရအောင်။ ${h} ဟာ ${roleOf(hero)} အဖြစ် ကစားရပါတယ်။ Skill တွေကတော့ ${skillList(hero)} တို့ပါ။ Early Game မှာ အလျင်မလိုဘဲ Farm ကို အဓိကထားပါ။ Mid Game ရောက်လာရင် အသင်းနဲ့အတူ လှုပ်ရှားပြီး Team Fight တွေမှာ ပါဝင်ပါ။ Late Game မှာတော့ နေရာယူတာ အရေးအကြီးဆုံးပါ။ ကိုယ့်ရဲ့ အခန်းကဏ္ဍကို နားလည်ပြီး ကစားရင် ${h} က အသင်းအတွက် အများကြီး အထောက်အကူ ဖြစ်စေပါတယ်။`,
    },
    {
      id: "breakdown-detailed", titleMy: "အရှည် · အသေးစိတ်", titleEn: "Detailed guide",
      script: `${h} ကို စတင်ကစားမယ့်သူတွေအတွက် အသေးစိတ် လမ်းညွှန်ပေးပါမယ်။ ${h} ဟာ ${roleOf(hero)} ဖြစ်ပါတယ်။ Skill အစီအစဉ်က ${skillList(hero)} တို့ပါ။ ပထမဆုံး Practice Mode မှာ Skill တစ်ခုချင်းစီကို စမ်းသုံးကြည့်ပါ။ ဘယ် Skill ကို ဘယ်အချိန်မှာ သုံးရမလဲ ဆိုတာ သိလာပါလိမ့်မယ်။${hero.build.length ? ` Build အတွက် အသုံးများတဲ့ Item တွေကတော့ ${hero.build.slice(0, 6).join("၊ ")} တို့ဖြစ်ပါတယ်။` : ""} ပွဲအစမှာ လုံခြုံအောင် ကစားပြီး Farm မပျက်အောင် ဂရုစိုက်ပါ။ ပွဲလယ်မှာ Map ကို ကြည့်ပြီး လိုအပ်တဲ့နေရာကို အချိန်မီ သွားပါ။ ပွဲနောက်ပိုင်းမှာ အမှားတစ်ခုက ပွဲကို ဆုံးဖြတ်နိုင်လို့ စိတ်ရှည်ရှည်နဲ့ အခွင့်အရေးကို စောင့်ပါ။ ဒီအချက်တွေကို လိုက်နာရင် ${h} နဲ့ ပိုပြီး ယုံကြည်မှုရှိရှိ ကစားနိုင်ပါလိမ့်မယ်။`,
    },
  ];
}

function skillCombo(hero: ReadyScriptHero): ReadyScript[] {
  const h = hero.hero;
  const names = hero.skills.map((skill) => skill.name);
  return [
    {
      id: "combo-short", titleMy: "အတို · Skill မိတ်ဆက်", titleEn: "Short skills intro",
      script: `${h} ရဲ့ Skill တွေက ${skillList(hero)} တို့ပါ။ Skill တွေကို တစ်ခုချင်းစီ မသုံးဘဲ အစီအစဉ်တကျ တွဲသုံးတတ်ဖို့ လိုပါတယ်။ အရင်ဆုံး Practice Mode မှာ လေ့ကျင့်ကြည့်ပါ။`,
    },
    {
      id: "combo-standard", titleMy: "အလယ် · Combo အစီအစဉ်", titleEn: "Standard combo flow",
      script: `${h} ကျွမ်းကျင်ဖို့ Skill အစီအစဉ်က အရေးကြီးပါတယ်။ Skill တွေကတော့ ${skillList(hero)} တို့ဖြစ်ပါတယ်။ တိုက်ပွဲမစခင် ကိုယ့် Skill တွေ အသင့်ရှိလား အရင် စစ်ပါ။ ရန်သူကို တွေ့တာနဲ့ Skill အားလုံးကို တစ်ပြိုင်နက် မသုံးပါနဲ့။ အခြေအနေကို ကြည့်ပြီး တစ်ဆင့်ချင်း သုံးပါ။ Ultimate ကိုတော့ အရေးကြီးဆုံး အချိန်အတွက်ပဲ ချန်ထားပါ။ ဒီလိုကစားရင် Combo က ပိုပြီး ထိရောက်လာပါလိမ့်မယ်။`,
    },
    {
      id: "combo-detailed", titleMy: "အရှည် · လေ့ကျင့်နည်း", titleEn: "Detailed practice plan",
      script: `${h} ရဲ့ Skill တွေကို အသေးစိတ် လေ့ကျင့်ကြည့်ရအောင်။ ${names.length ? `Skill နာမည်တွေက ${names.join("၊ ")} တို့ပါ။` : ""} ပထမအဆင့်အနေနဲ့ Skill တစ်ခုချင်းစီရဲ့ Range နဲ့ Cooldown ကို မှတ်မိအောင် လုပ်ပါ။ ဒုတိယအဆင့်မှာ Skill နှစ်ခုကို တွဲသုံးတဲ့ အလေ့အကျင့်ကို ထပ်ခါထပ်ခါ လေ့ကျင့်ပါ။ တတိယအဆင့်မှာတော့ Ultimate အပါအဝင် Combo အပြည့်အစုံကို စမ်းပါ။ တကယ့်ပွဲမှာ ရန်သူက ကိုယ့် Combo ကို ရှောင်နိုင်တာမို့ အချိန်ကိုက် သုံးတတ်ဖို့ လိုပါတယ်။ Skill လွဲသွားရင် နောက်ဆုတ်ပြီး Cooldown ပြည့်အောင် စောင့်ပါ။ ဒီလို စနစ်တကျ လေ့ကျင့်ရင် ${h} ကို လက်တွေ့ပွဲမှာ ယုံကြည်မှုရှိရှိ သုံးနိုင်လာပါမယ်။`,
    },
  ];
}

function rankedPlan(hero: ReadyScriptHero): ReadyScript[] {
  const h = hero.hero;
  return [
    {
      id: "ranked-short", titleMy: "အတို · Ranked အစီအစဉ်", titleEn: "Short ranked plan",
      script: `${h} နဲ့ Ranked ကစားမယ်ဆိုရင် ပွဲအစမှာ Farm ကို အဓိကထားပါ။ ပွဲလယ်မှာ အသင်းနဲ့အတူ Objective တွေ ယူပါ။ ပွဲနောက်ပိုင်းမှာ တစ်ယောက်တည်း မသွားဘဲ အသင်းနဲ့ အတူတူ နေပါ။`,
    },
    {
      id: "ranked-standard", titleMy: "အလယ် · ပွဲစဉ်အလိုက်", titleEn: "Standard match plan",
      script: `${h} နဲ့ Ranked ပွဲကို ဘယ်လို ကစားမလဲ။ ${h} ဟာ ${roleOf(hero)} ဖြစ်လို့ ကိုယ့် Lane ကို အရင် ထိန်းပါ။ Early Game မှာ မလိုအပ်ဘဲ မတိုက်ဘဲ Farm နဲ့ Level ကို မြှင့်ပါ။ Mid Game မှာ Map ကို ကြည့်ပြီး အသင်းဖော်တွေ လိုအပ်တဲ့နေရာကို သွားကူပါ။ Objective ယူမယ့်အချိန်မှာ အသင်းနဲ့ အတူတူ ရှိနေဖို့ လိုပါတယ်။ Late Game မှာ အမှားတစ်ခုက ပွဲကို ဆုံးဖြတ်နိုင်လို့ စိတ်ရှည်ပါ။ ဒီအစီအစဉ်အတိုင်း ကစားရင် အနိုင်ရဖို့ အခွင့်အရေး ပိုများလာပါမယ်။`,
    },
    {
      id: "ranked-detailed", titleMy: "အရှည် · အခြေအနေအလိုက်", titleEn: "Detailed adaptive plan",
      script: `${h} နဲ့ Ranked တက်ချင်သူတွေအတွက် အသေးစိတ် အစီအစဉ် ပြောပြပေးပါမယ်။ ပွဲအစမှာ ကိုယ့် Lane ကို လုံခြုံအောင် ကစားပြီး Farm မပျက်ပါစေနဲ့။ သာနေတယ်ဆိုရင် ရန်သူကို ဖိအားပေးပြီး Objective တွေ စောစော ယူပါ။ နိမ့်နေတယ်ဆိုရင် အလျင်မလိုဘဲ Farm ပြန်ယူပြီး အခွင့်အရေးကို စောင့်ပါ။ Mid Game မှာ Vision ကို ဂရုစိုက်ပြီး တစ်ယောက်တည်း အဝေးကြီး မသွားပါနဲ့။ Team Fight မစခင် ကိုယ့် Skill တွေ အသင့်ရှိလား စစ်ပါ။ Late Game မှာ အသင်းနဲ့အတူ စုပြီး အရေးကြီးဆုံး တိုက်ပွဲကို သေချာ ကစားပါ။ အနိုင်ရနေချိန်မှာ လောဘမကြီးဖို့နဲ့ ရှုံးနေချိန်မှာ စိတ်မလျှော့ဖို့က ${h} နဲ့ Ranked တက်ဖို့ သော့ချက်ပါပဲ။`,
    },
  ];
}

function positioning(hero: ReadyScriptHero): ReadyScript[] {
  const h = hero.hero;
  return [
    {
      id: "positioning-short", titleMy: "အတို · နေရာယူနည်း", titleEn: "Short positioning",
      script: `${h} ကစားတဲ့အခါ နေရာယူမှန်ဖို့ အရေးကြီးပါတယ်။ ရန်သူ Skill တွေ မထိနိုင်တဲ့နေရာမှာ နေပါ။ အသင်းဖော်တွေနဲ့ အရမ်းမဝေးအောင် ဂရုစိုက်ပါ။`,
    },
    {
      id: "positioning-standard", titleMy: "အလယ် · အမှားများ", titleEn: "Standard mistakes",
      script: `${h} ကစားသူတွေ အများဆုံး လုပ်မိတဲ့ အမှားတွေကို ပြောပြပေးပါမယ်။ ပထမအမှားက တစ်ယောက်တည်း ရှေ့တက်သွားတာပါ။ ဒုတိယအမှားက Map မကြည့်ဘဲ Farm ယူနေတာပါ။ တတိယအမှားက Skill တွေ မရှိဘဲ တိုက်ပွဲဝင်တာပါ။ ${h} ဟာ ${roleOf(hero)} ဖြစ်လို့ ကိုယ့်နေရာကို သေချာ ရွေးရပါမယ်။ တိုက်ပွဲမစခင် ရန်သူတွေ ဘယ်မှာလဲ အရင် ကြည့်ပါ။ အန္တရာယ်ရှိရင် နောက်ဆုတ်ဖို့ မတွန့်ဆုတ်ပါနဲ့။ ဒီအမှားတွေ ပြင်နိုင်ရင် ကစားပုံ သိသိသာသာ တိုးတက်လာပါမယ်။`,
    },
    {
      id: "positioning-detailed", titleMy: "အရှည် · အဆင့်မြင့်", titleEn: "Detailed advanced positioning",
      script: `${h} ကို အဆင့်မြင့်မြင့် ကစားချင်ရင် Positioning ကို ကျွမ်းကျင်ရပါမယ်။ တိုက်ပွဲမစခင်ကတည်းက ကိုယ် ဘယ်မှာရပ်မလဲ၊ ဘယ်ဘက်ကို ဆုတ်မလဲ ကြိုစဉ်းစားထားပါ။ ရန်သူရဲ့ အရေးကြီး Skill တွေ သုံးပြီးမှ တိုက်ပွဲထဲ ဝင်ပါ။ အသင်းဖော်တွေရဲ့ နောက်မှာ နေရင် လုံခြုံပေမဲ့ အရမ်းဝေးရင် အကူအညီ မပေးနိုင်ပါဘူး။ Map ပေါ်မှာ ရန်သူ မမြင်ရရင် သတိထားပြီး ရှေ့မတက်ပါနဲ့။ ကိုယ့်ရဲ့ အခန်းကဏ္ဍက ${roleOf(hero)} ဖြစ်တာမို့ အသင်းအတွက် အသုံးဝင်ဆုံးနေရာမှာ နေပါ။ ပွဲနောက်ပိုင်းမှာ သေတစ်ခါက အရမ်းအရေးကြီးလို့ အသက်ရှင်ဖို့ကို ဦးစားပေးပါ။ ဒီအချက်တွေကို လေ့ကျင့်ရင် ${h} နဲ့ ကစားပုံ အဆင့်တက်လာပါလိမ့်မယ်။`,
    },
  ];
}

function matchups(hero: ReadyScriptHero): ReadyScript[] {
  const h = hero.hero;
  const threats = hero.threats.slice(0, 3);
  const counters = hero.counters.slice(0, 3);
  return [
    {
      id: "matchup-short", titleMy: "အတို · ပြိုင်ဘက်", titleEn: "Short matchups",
      script: `${h} ကစားတဲ့အခါ ပြိုင်ဘက်အပေါ် မူတည်ပြီး ကစားပုံ ပြောင်းရပါတယ်။${threats.length ? ` ${threats.join("၊ ")} လို Hero တွေနဲ့ တွေ့ရင် သတိထားပါ။` : ""} အသင်းဖော်တွေနဲ့ ပူးပေါင်းကစားရင် ပိုပြီး အားကောင်းလာပါတယ်။`,
    },
    {
      id: "matchup-standard", titleMy: "အလယ် · Counter နည်း", titleEn: "Standard counterplay",
      script: `${h} ရဲ့ ပြိုင်ဘက်တွေအကြောင်း ပြောပြပေးပါမယ်။${threats.length ? ` သတိထားရမယ့် Hero တွေက ${threats.join("၊ ")} တို့ပါ။ ဒီ Hero တွေနဲ့ တွေ့ရင် တစ်ယောက်တည်း မတိုက်ဘဲ အသင်းကို စောင့်ပါ။` : " ခက်ခဲတဲ့ ပြိုင်ဘက်နဲ့ တွေ့ရင် တစ်ယောက်တည်း မတိုက်ဘဲ အသင်းကို စောင့်ပါ။"}${counters.length ? ` ${counters.join("၊ ")} တို့လို Hero တွေကိုတော့ ${h} က ပိုပြီး ကိုင်တွယ်နိုင်ပါတယ်။` : ""} Draft မကောင်းရင်တောင် စိတ်မလျှော့ပါနဲ့။ အသင်းလိုက် ပူးပေါင်းမှုက တစ်ဦးချင်း အားနည်းချက်ကို ကာကွယ်ပေးနိုင်ပါတယ်။`,
    },
    {
      id: "matchup-detailed", titleMy: "အရှည် · အသင်းလိုက်", titleEn: "Detailed team synergy",
      script: `${h} ကို အသင်းလိုက် ဘယ်လို ကစားမလဲ အသေးစိတ် ပြောပြပေးပါမယ်။ ${h} ဟာ ${roleOf(hero)} ဖြစ်လို့ အသင်းဖော်တွေရဲ့ အခန်းကဏ္ဍနဲ့ တွဲဖက်ကစားဖို့ လိုပါတယ်။${threats.length ? ` ${threats.join("၊ ")} လို ပြိုင်ဘက်တွေ ပါလာရင် အစပိုင်းမှာ လုံခြုံအောင် ကစားပြီး အသင်းအကူအညီကို စောင့်ပါ။` : ""}${counters.length ? ` ${counters.join("၊ ")} တို့ပါတဲ့ ပွဲတွေမှာတော့ ${h} က ပိုပြီး အခွင့်အရေး ရှိပါတယ်။` : ""} Team Fight မှာ ကိုယ့် Target ကို သေချာ ရွေးပါ။ အသင်းဖော်တွေ စတိုက်တဲ့ အချိန်ကိုက် လိုက်ပါ။ Draft အခြေအနေ မကောင်းရင် Objective တွေကို အလဲအလှယ် လုပ်ပြီး ပွဲကို ရှည်အောင် ကစားပါ။ အသင်းနဲ့ ဆက်သွယ်မှု ကောင်းရင် ${h} ရဲ့ စွမ်းဆောင်ရည် အပြည့်အဝ ထွက်လာပါလိမ့်မယ်။`,
    },
  ];
}

const BUILDERS: Record<string, (hero: ReadyScriptHero) => ReadyScript[]> = {
  "hero-breakdown": breakdown,
  "skill-combo-mastery": skillCombo,
  "ranked-match-plan": rankedPlan,
  "positioning-mistakes": positioning,
  "matchups-team-synergy": matchups,
};

export function buildReadyScripts(templateId: string, hero: ReadyScriptHero): ReadyScript[] {
  return BUILDERS[templateId]?.(hero) ?? [];
}
