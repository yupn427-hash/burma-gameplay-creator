export interface BilingualContent {
  en: string;
  my: string;
}

export interface GameConceptSpec {
  title: BilingualContent;
  gameMechanics: BilingualContent;
  playerControls: BilingualContent;
  levelDesign: BilingualContent;
  scoringSystem: BilingualContent;
}

export const gameConceptSpec: GameConceptSpec = {
  title: {
    en: "Golden Pagoda Journey (2D Mobile Casual Game)",
    my: "ရွှေဘုံစံ ဘုရားဖူးခရီး (၂ဒီ မိုဘိုင်းလ် ပေါ့ပေါ့ပါးပါး ဂိမ်း)"
  },
  gameMechanics: {
    en: "A simple 2D vertical-climbing platformer where the player guides a friendly temple explorer hopping upwards across floating cloud and stone platforms. Avoid gentle hazards like floating birds and collect lotus flowers for bonus points. Designed for short mobile gaming sessions with one-touch tap controls.",
    my: "ကစားသူသည် ချစ်စရာ ရှေးဟောင်းသုတေသန စူးစမ်းလေ့လာသူကို တိမ်တိုက်များနှင့် ကျောက်တုံးစင်မြင့်များပေါ်သို့ အပေါ်သို့ တက်လှုံ့ဆော်ပေးရသည့် ရိုးရှင်းသော ၂ဒီ ဒေါင်လိုက်တက်လှမ်းခြင်း ဂိမ်းဖြစ်ပါသည်။ ငှက်ငယ်များကဲ့သို့ အတားအဆီးများကို ရှောင်ရှားပြီး ဘောနပ်စ်အမှတ်များအတွက် ကြာပန်းများကို စုဆောင်းပါ။ လက်တစ်ဖက်တည်းဖြင့် တစ်ချက်ထိရုံဖြင့် ကစားနိုင်ရန် အထူးဒီဇိုင်းထုတ်ထားပါသည်။"
  },
  playerControls: {
    en: "One-touch portrait controls. Tap anywhere on the mobile screen to make the character jump to the left or right platform. Hold lightly for a higher boost across wider gaps. Extremely responsive and optimized for mobile touchscreens.",
    my: "မိုဘိုင်းလ်ဖုန်းမျက်နှာပြင်ပေါ်တွင် လက်တစ်ဖက်တည်းဖြင့် ထိန်းချုပ်ခြင်း။ ဇာတ်ကောင်ကို ဘယ်ဘက် သို့မဟုတ် ညာဘက်စင်မြင့်သို့ ခုန်ကူးစေရန် မျက်နှာပြင်ပေါ်ရှိ မည်သည့်နေရာကိုမဆို တို့ထိပါ။ အကွာအဝေးပိုကျယ်သော နေရာများအတွက် အနည်းငယ်ဖိထားပြီး ခုန်ပါ။ မိုဘိုင်းလ်ထိတွေ့မျက်နှာပြင်များအတွက် အထူးသင့်လျော်ပြီး တုံ့ပြန်မှုမြန်ဆန်ပါသည်။"
  },
  levelDesign: {
    en: "Progressive vertical levels ranging from peaceful temple courtyards to misty mountain peaks. Each level introduces gentle increments in platform spacing and moving hazards, keeping the learning curve smooth for beginner players.",
    my: "အေးချမ်းသာယာသော ဘုရားဝင်းများမှသည် မြူဆိုင်းနေသော တောင်ထိပ်များအထိ တဖြည်းဖြည်း တက်လှမ်းရသည့် အဆင့်များ ဖြစ်ပါသည်။ အဆင့်တစ်ခုချင်းစီတွင် စင်မြင့်အကွာအဝေးနှင့် ရွေ့လျားအတားအဆီးများကို အနည်းငယ်စီ တိုးမြှင့်ထားသဖြင့် အစပြုသူများအတွက် သင်ယူရလွယ်ကူစေပါသည်။"
  },
  scoringSystem: {
    en: "Points are earned by ascending height (1 meter = 1 point), collecting golden lotus flowers (+50 points), and completing level milestones. High scores are saved locally with encouragement badges for beginner achievements.",
    my: "အမြင့်ပေတက်လှမ်းမှု (၁ မီတာ = ၁ မှတ်)၊ ရွှေကြာပန်းများ စုဆောင်းခြင်း (+၅၀ မှတ်) နှင့် အဆင့်မှတ်တိုင်များ အောင်မြင်ခြင်းတို့ဖြင့် ရမှတ်များ ရရှိမည်ဖြစ်ပါသည်။ အစပြုသူများအတွက် အောင်မြင်မှုတံဆိပ်များနှင့်အတူ အမှတ်အများဆုံးစာရင်းကို ဖုန်းအတွင်း သိမ်းဆည်းပေးမည် ဖြစ်ပါသည်။"
  }
};