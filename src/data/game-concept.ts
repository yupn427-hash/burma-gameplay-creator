export interface GameMechanic {
  id: string;
  name: string;
  description: string;
  importance: string;
}

export interface GameControl {
  action: string;
  input: string;
  description: string;
}

export interface GameLevel {
  levelNumber: number;
  name: string;
  objective: string;
  difficulty: "လွယ်ကူ" | "အသင့်အတင့်" | "ခက်ခဲ" | "အထူးခက်ခဲ";
  hazards: string[];
}

export interface GameScoring {
  metric: string;
  points: number;
  description: string;
}

export interface GameDevPlanItem {
  phase: string;
  timeline: string;
  tasks: string[];
  status: "ပြီးစီး" | "လုပ်ဆောင်ဆဲ" | "စီစဉ်ဆဲ";
}

export interface GameConcept {
  title: string;
  tagline: string;
  genre: string;
  platform: string;
  targetAudience: string;
  overview: string;
  mechanics: GameMechanic[];
  controls: GameControl[];
  levels: GameLevel[];
  scoring: GameScoring[];
  devPlan: GameDevPlanItem[];
}

export const burmeseGameConcept: GameConcept = {
  title: "မြန်မာ့ကျားနှင့် သစ်တောစွန့်စားခန်း",
  tagline: "သစ်တောစိမ်းလန်းရာတွင် စွန့်စားခန်းဆင်နွှဲမည့် ပျော်စရာ ၂ဒီ မိုဘိုင်းဂိမ်း",
  genre: "၂ဒီ ပလက်ဖောင်း (2D Platformer / Action)",
  platform: "မိုဘိုင်းဖုန်းများ (Android / iOS)",
  targetAudience: "အသက်အရွယ်မရွေး ကစားနိုင်သော ဂိမ်းဝါသနာရှင်များ",
  overview: "ဤဂိမ်းသည် မြန်မာ့ရိုးရာသစ်တော၏ သဘာဝအလှအပများကို နောက်ခံပြုထားပြီး၊ သွက်လက်သော ကျားငယ်လေးတစ်ကောင်၏ အတားအဆီးများကို ကျော်ဖြတ်ကာ ပန်းတိုင်သို့ ရောက်အောင် ပံ့ပိုးပေးရသည့် ၂ဒီ မိုဘိုင်းဂိမ်းဖြစ်ပါသည်။",
  mechanics: [
    {
      id: "mech-1",
      name: "ခုန်ပျံခြင်း (Jump & Double Jump)",
      description: "ကွက်လပ်များနှင့် အတားအဆီးများကို ကျော်လွှားရန် တစ်ချက်ခုန်ခြင်းနှင့် လေထဲတွင် နှစ်ထပ်ခုန်ခြင်းများကို အသုံးပြုရသည်။",
      importance: "အမြင့်ဆုံး"
    },
    {
      id: "mech-2",
      name: "သစ်သီးစုဆောင်းခြင်း (Fruit Collection)",
      description: "လမ်းတစ်လျှောက်တွင် ရှိသော ဒေသန္တရသစ်သီးများနှင့် အမှတ်တံဆိပ်များကို စုဆောင်းခြင်းဖြင့် အထူးစွမ်းရည်များကို ရရှိစေသည်။",
      importance: "အလယ်အလတ်"
    },
    {
      id: "mech-3",
      name: "အမြန်ပြေးခြင်း (Dash Boost)",
      description: "အန္တရာယ်ရှိသော ရန်သူများနှင့် ကျောက်တုံးပြိုကျမှုများမှ အမြန်ရှောင်တိမ်းရန် Dash လုပ်ဆောင်ချက်ကို အသုံးပြုနိုင်သည်။",
      importance: "အမြင့်ဆုံး"
    }
  ],
  controls: [
    {
      action: "ဘယ်/ညာ ရွေ့လျားရန်",
      input: "မျက်နှာပြင်ဘယ်ဘက်ရှိ လမ်းညွှန်ခလုတ် (Virtual D-Pad)",
      description: "ကျားငယ်လေးကို ဘယ်ဘက် သို့မဟုတ် ညာဘက်သို့ ချောမွေ့စွာ ရွေ့လျားစေသည်။"
    },
    {
      action: "ခုန်ရန်",
      input: "ညာဘက်အောက်ထောင့်ရှိ ခုန်ခလုတ် (Jump Button)",
      description: "တစ်ချက်နှိပ်ပါက ခုန်မည်ဖြစ်ပြီး၊ လေထဲတွင် တစ်ကြိမ်ထပ်နှိပ်ပါက နှစ်ထပ်ခုန် (Double Jump) ဖြစ်သွားမည်။"
    },
    {
      action: "အမြန်ပြေးရန် / ရှောင်တိမ်းရန်",
      input: "ညာဘက်အပေါ်ထောင့်ရှိ Dash ခလုတ်",
      description: "အရေးပေါ်အခြေအနေများတွင် ရှေ့သို့အမြန်ပြေးရန် အသုံးပြုသည်။"
    }
  ],
  levels: [
    {
      levelNumber: 1,
      name: "စိမ်းလန်းစိုပြည် သစ်တောအစွန်",
      objective: "ပထမအဆင့် အတားအဆီးများကို ကျော်ဖြတ်ပြီး ထွက်ပေါက်သို့ ရောက်ရှိရန်",
      difficulty: "လွယ်ကူ",
      hazards: ["သေးငယ်သော ချောက်များ", "ချော်လဲနိုင်သော သစ်တုံးများ"]
    },
    {
      levelNumber: 2,
      name: "ရေတံခွန်နှင့် ကျောက်ဆောင်လမ်း",
      objective: "ရေတံခွန်အနီးရှိ ကျောက်တုံးများပေါ် ခုန်ကူးကာ အထက်သို့တက်ရန်",
      difficulty: "အသင့်အတင့်",
      hazards: ["ရေစီးကြောင်း အတားအဆီး", "ရွေ့လျားနေသော ကျောက်တုံးများ"]
    },
    {
      levelNumber: 3,
      name: "လျှို့ဝှက် ရွှေကျား ဂူ",
      objective: "မှောင်မိုက်သောဂူအတွင်း အန္တရာယ်များကို ရှောင်တိမ်းကာ ဘဏ္ဍာပစ္စည်းများကို ရှာဖွေရန်",
      difficulty: "ခက်ခဲ",
      hazards: ["အဆိပ်ရှိသော အပင်များ", "ပိတ်ဆို့နေသော အမှောင်ထု"]
    }
  ],
  scoring: [
    {
      metric: "သစ်သီးတစ်လုံး စုဆောင်းခြင်း",
      points: 100,
      description: "လမ်းတွင်တွေ့ရသော သစ်သီးတိုင်းအတွက် အမှတ် ၁၀၀ ရရှိမည်။"
    },
    {
      metric: "အထူးရတနာ သိမ်းဆည်းခြင်း",
      points: 500,
      description: "ဝှက်ထားသော ရွှေပန်းကန် သို့မဟုတ် အထူးသင်္ကေတအတွက် အမှတ် ၅၀၀ ရရှိမည်။"
    },
    {
      metric: "အဆင့်ပြီးမြောက်ချိန် ဘောနပ်စ်",
      points: 1000,
      description: "အဆင့်တစ်ခုကို သတ်မှတ်ချိန်ထက် စောပြီး ပြီးမြောက်ပါက အချိန်အလိုက် ဘောနပ်စ်ရမှတ်များ ဆွတ်ခူးမည်။"
    }
  ],
  devPlan: [
    {
      phase: "အဆင့် ၁ - စီမံချက်ဒီဇိုင်းနှင့် အကြိုသုတေသန",
      timeline: "ရက်သတ္တပတ် ၁ - ၂",
      tasks: [
        "ဂိမ်းသဘောတရားနှင့် ဇာတ်ကောင်ဒီဇိုင်းရေးဆွဲခြင်း",
        "မြန်မာဘာသာဖြင့် ယူအိုင် (UI) နှင့် စာသားများ အတည်ပြုခြင်း",
        "နည်းပညာပိုင်းဆိုင်ရာ အခြေခံတည်ဆောက်ခြင်း"
      ],
      status: "ပြီးစီး"
    },
    {
      phase: "အဆင့် ၂ - ပုံဖော်ခြင်းနှင့် ဂိမ်းစက်ပြင်များ တည်ဆောက်ခြင်း",
      timeline: "ရက်သတ္တပတ် ၃ - ၆",
      tasks: [
        "၂ဒီ ကာတွန်းပုံစံများ ရေးဆွဲခြင်း",
        "ခုန်ခြင်း၊ ပြေးခြင်းနှင့် ထိန်းချုပ်မှုစနစ်များ ရေးသားခြင်း",
        "အဆင့် ( Levels ) ၁ မှ ၃ ထိ ဖန်တီးခြင်း"
      ],
      status: "လုပ်ဆောင်ဆဲ"
    },
    {
      phase: "အဆင့် ၃ - စမ်းသပ်ခြင်းနှင့် ဖြန့်ချိခြင်း",
      timeline: "ရက်သတ္တပတ် ၇ - ၈",
      tasks: [
        "မိုဘိုင်းလ်ဖုန်းအမျိုးမျိုးတွင် စမ်းသပ်မောင်းနှင်ခြင်း (Testing)",
        "အမှားအယွင်းများ (Bugs) ပြင်ဆင်ခြင်း",
        "Google Play Store နှင့် App Store တို့တွင် တင်သွင်းရန် အဆင်သင့်ဖြစ်စေခြင်း"
      ],
      status: "စီစဉ်ဆဲ"
    }
  ]
};