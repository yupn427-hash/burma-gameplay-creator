export type RecapBeatKey = "hook" | "setup" | "climax" | "ending";

export type RecapBeats = Record<RecapBeatKey, string>;

export type RecapGenreTemplate = {
  id: string;
  labelEn: string;
  labelMy: string;
  descEn: string;
  descMy: string;
  language: "my" | "en" | "mixed";
  beatsEn: RecapBeats;
  beatsMy: RecapBeats;
};

export type RecapVoicePreset = {
  id: string;
  labelEn: string;
  labelMy: string;
  descEn: string;
  descMy: string;
  voice: string;
  style: string;
  customStyle: string;
};

export const RECAP_BEAT_META: ReadonlyArray<{
  key: RecapBeatKey;
  step: string;
  labelEn: string;
  labelMy: string;
  hintEn: string;
  hintMy: string;
}> = [
  {
    key: "hook",
    step: "01",
    labelEn: "Hook",
    labelMy: "ဆွဲဆောင်မည့်အစ (Hook)",
    hintEn: "Grab attention in the first 3–5 seconds",
    hintMy: "ပထမ ၃–၅ စက္ကန့်အတွင်း ကြည့်သူစိတ်ဝင်စားအောင် စပါ",
  },
  {
    key: "setup",
    step: "02",
    labelEn: "Story Setup",
    labelMy: "ဇာတ်ကြောင်းအစ (Setup)",
    hintEn: "Who, where, and what problem starts the recap",
    hintMy: "ဘယ်သူတွေလဲ၊ ဘာပြဿနာနဲ့ စတင်လဲ အတိုချုံးပြောပါ",
  },
  {
    key: "climax",
    step: "03",
    labelEn: "Climax / Turn",
    labelMy: "အမြင့်ဆုံးအခန်း (Climax)",
    hintEn: "The big fight, twist, or decisive moment",
    hintMy: "အဓိက တိုက်ပွဲ၊ အလှည့်အပြောင်း သို့မဟုတ် အရေးကြီးဆုံးအခန်း",
  },
  {
    key: "ending",
    step: "04",
    labelEn: "Ending / CTA",
    labelMy: "အဆုံးသတ် (Ending)",
    hintEn: "Wrap up the result and invite viewers to follow",
    hintMy: "ရလဒ်ကို အနှစ်ချုပ်ပြီး Like/Follow ဖိတ်ခေါ်ပါ",
  },
] as const;

export const RECAP_HOOK_STARTERS: ReadonlyArray<{
  id: string;
  labelEn: string;
  labelMy: string;
  textEn: string;
  textMy: string;
}> = [
  {
    id: "twist",
    labelEn: "Unexpected Twist",
    labelMy: "မထင်မှတ်တဲ့ အလှည့်အပြောင်း",
    textEn: "In just a few seconds, everything everyone thought was safe completely flips upside down.",
    textMy: "စက္ကန့်ပိုင်းလေးအတွင်းမှာပဲ ဘယ်သူမှ မထင်ထားတဲ့ အလှည့်အပြောင်းကြီး ဖြစ်သွားပါတော့တယ်။",
  },
  {
    id: "underdog",
    labelEn: "1v4 Underdog",
    labelMy: "တစ်ယောက်တည်း ပြန်နိုင်ခန်း",
    textEn: "Everyone thought this match was over—until one player refused to back down.",
    textMy: "အားလုံးက ဒီပွဲ ရှုံးပြီလို့ ထင်နေတဲ့အချိန်မှာ တစ်ယောက်တည်းက ပွဲအခြေအနေကို ပြောင်းပစ်လိုက်ပါတယ်။",
  },
  {
    id: "mistake",
    labelEn: "Costly Mistake",
    labelMy: "တစ်ချက်မှားလို့ ဆုံးရှုံး",
    textEn: "One tiny mistake in this scene changed the outcome of the entire story.",
    textMy: "ဒီအခန်းထဲက အမှားလေးတစ်ခုတည်းက ဇာတ်လမ်းတစ်ခုလုံးကို ပြောင်းလဲသွားစေခဲ့ပါတယ်။",
  },
  {
    id: "secret",
    labelEn: "Hidden Secret",
    labelMy: "ဖုံးကွယ်ထားတဲ့ လျှို့ဝှက်ချက်",
    textEn: "Behind this calm opening lies a secret nobody noticed until the very end.",
    textMy: "အေးဆေးနေတဲ့ အစပိုင်းနောက်ကွယ်မှာ နောက်ဆုံးအခန်းရောက်မှ သိရမယ့် လျှို့ဝှက်ချက်တစ်ခု ရှိနေပါတယ်။",
  },
];

export const RECAP_GENRE_TEMPLATES: ReadonlyArray<RecapGenreTemplate> = [
  {
    id: "movie-mystery",
    labelEn: "Movie Recap",
    labelMy: "Movie Recap ဇာတ်လမ်း",
    descEn: "Fast-paced movie summary with suspense hook and twist ending",
    descMy: "ရုပ်ရှင် Recap များအတွက် စိတ်ဝင်စားဖွယ် Hook နဲ့ အလှည့်အပြောင်းပုံစံ",
    language: "my",
    beatsEn: {
      hook: "Everyone in the room thinks this stranger is harmless—until the doors lock from the outside.",
      setup: "Our main character only came here for one quiet night, carrying nothing but an old key and a warning.",
      climax: "When the lights cut out, he realizes the trap was built specifically for him, forcing a split-second choice.",
      ending: "He walks out alive with the truth in hand, leaving the mastermind stunned. Would you have taken the same risk?",
    },
    beatsMy: {
      hook: "အစပိုင်းမှာတော့ ဘာမှမထူးခြားသလို ထင်ရပေမဲ့ တံခါးပိတ်သွားတဲ့အချိန်မှာပဲ အားလုံး ထိတ်လန့်သွားကြပါတော့တယ်။",
      setup: "ဇာတ်လိုက်က အေးအေးဆေးဆေး တစ်ညတာ ဖြတ်သန်းဖို့ပဲ ရောက်လာခဲ့ပေမဲ့ သူ့လက်ထဲက သော့ဟောင်းလေးက ပြဿနာအစ ဖြစ်နေပါတယ်။",
      climax: "မီးတွေပျက်သွားတဲ့အချိန်မှာ ဒီထောင်ချောက်က သူ့ကို ရည်ရွယ်ပြီး ဆင်ထားတာမှန်း သိလိုက်ရပြီး စက္ကန့်ပိုင်းအတွင်း ဆုံးဖြတ်ချက်ချရပါတော့တယ်။",
      ending: "နောက်ဆုံးမှာတော့ အမှန်တရားကို ဖော်ထုတ်ပြီး အသက်ရှင်လျက် ပြန်ထွက်နိုင်ခဲ့ပါတယ်။ သင်သာဆိုရင် ဒီလိုစွန့်စားရဲမလား Comment မှာ ပြောခဲ့ဦးနော်။",
    },
  },
  {
    id: "anime-comeback",
    labelEn: "Anime Recap",
    labelMy: "Anime Recap စွမ်းအားပြခန်း",
    descEn: "Dramatic anime recap beat structure from underdog to awakening",
    descMy: "Anime Recap များအတွက် အားနည်းရာကနေ စွမ်းအားနိုးထလာတဲ့ ဇာတ်ကွက်",
    language: "my",
    beatsEn: {
      hook: "Laughed at by the entire academy, the weakest fighter is about to awaken a power nobody has seen in a century.",
      setup: "After losing his team in the first round, he enters the arena with broken gear and zero backup.",
      climax: "Just as the champion strikes the finishing blow, the seal breaks—turning the whole stadium silent in one move.",
      ending: "From last place to undefeated, his real journey only begins here. Follow for Part 2 of this recap.",
    },
    beatsMy: {
      hook: "တစ်ကျောင်းလုံးက အားအနည်းဆုံးလို့ ဝိုင်းရယ်နေကြတဲ့ သူက နှစ်တစ်ရာအတွင်း ဘယ်သူမှ မမြင်ဖူးတဲ့ စွမ်းအားကို နိုးထပြတော့မှာပါ။",
      setup: "ပထမအကျော့မှာ အသင်းရှုံးသွားပြီးနောက် လက်နက်အကျိုးနဲ့ တစ်ယောက်တည်း ပြိုင်ကွင်းထဲ ဝင်လာခဲ့ပါတယ်။",
      climax: "ချန်ပီယံက အဆုံးသတ်တိုက်ကွက် ထုတ်လိုက်တဲ့ စက္ကန့်မှာပဲ ချုပ်နှောင်မှု ပွင့်သွားပြီး တစ်ကွင်းလုံး တိတ်ဆိတ်သွားအောင် ပြန်တိုက်ပြလိုက်ပါတယ်။",
      ending: "အဆင့်အနိမ့်ဆုံးကနေ ရှုံးပွဲမရှိသူ ဖြစ်လာတဲ့ သူ့ရဲ့ခရီးက အခုမှ စတင်တာပါ။ Part 2 ဆက်ကြည့်ဖို့ Follow လုပ်ထားပါဦး။",
    },
  },
  {
    id: "gaming-story",
    labelEn: "Gaming Comeback",
    labelMy: "Gaming Comeback Recap",
    descEn: "High-retention 4-beat narration for clutch gaming clips",
    descMy: "MOBA / FPS Comeback Gameplay Recap များအတွက် အမြန်နှုန်း ဇာတ်ကြောင်း",
    language: "mixed",
    beatsEn: {
      hook: "Down 10,000 gold and two towers gone—most teams surrender here, but watch what happens next.",
      setup: "With four teammates down, only our carry stays near the high ground waiting for the enemy mistake.",
      climax: "The enemy dives too deep without vision. One clean combo wipes three players and flips the map instantly.",
      ending: "They push straight down mid and steal the comeback victory in 18 seconds. GG—save this play for your ranked games.",
    },
    beatsMy: {
      hook: "Gold ၁၀,၀၀၀ လောက် ပြတ်နေပြီး Tower တွေလည်း မကျန်တော့တဲ့အချိန်မှာ ဘယ်လို Comeback ပြန်နိုင်သွားလဲ ကြည့်လိုက်ပါ။",
      setup: "အသင်းဖော် လေးယောက်လုံး ကျသွားပြီးနောက် High Ground နားမှာ တစ်ယောက်တည်း ရန်သူ့အမှားကို စောင့်နေခဲ့ပါတယ်။",
      climax: "ရန်သူတွေ Vision မရှိဘဲ အတင်းဝင်ချလာတဲ့အချိန် Combo တစ်ချက်တည်းနဲ့ သုံးယောက်ဆက်တိုက် ဖြုတ်ချပြီး ပွဲအခြေအနေ ပြောင်းပစ်လိုက်ပါတယ်။",
      ending: "Mid Lane ကနေ တိုက်ရိုက်ပြန်တက်ပြီး ၁၈ စက္ကန့်အတွင်း Victory ယူသွားနိုင်ခဲ့ပါတယ်။ GG ပါ—Ranked မှာ ဒီလိုစိတ်ရှည်ဖို့ မမေ့နဲ့နော်။",
    },
  },
  {
    id: "hero-spotlight",
    labelEn: "Character Breakdown",
    labelMy: "Hero / Character Recap",
    descEn: "Explain a hero or character's hidden trick in 4 short steps",
    descMy: "Hero သို့မဟုတ် ဇာတ်ကောင်တစ်ယောက်ရဲ့ လျှို့ဝှက်ကစားကွက် ရှင်းပြချက်",
    language: "mixed",
    beatsEn: {
      hook: "Stop spamming the ultimate first—this single skill order doubles your damage in every fight.",
      setup: "Most players jump straight in and get stunned before finishing their combo.",
      climax: "Wait one second for the enemy dash, trigger Skill 2 into Ultimate, and lock down the backline safely.",
      ending: "Try this timing in your next match and tell me your win streak in the comments.",
    },
    beatsMy: {
      hook: "Ultimate ကို အစကတည်းက မဖြုန်းပါနဲ့—ဒီ Skill အစီအစဉ်လေး ပြောင်းလိုက်ရုံနဲ့ Damage နှစ်ဆ တက်သွားပါလိမ့်မယ်။",
      setup: "ကစားသမားအများစုက ချက်ချင်း ဝင်ခုန်တတ်တာကြောင့် Combo မပြည့်ခင် Stun မိပြီး ကျသွားတတ်ပါတယ်။",
      climax: "ရန်သူ့ Dash ကုန်အောင် ၁ စက္ကန့်စောင့်ပြီး Skill 2 နဲ့ Ultimate တွဲသုံးလိုက်ရင် Backline ကို အေးဆေး ရှင်းနိုင်ပါတယ်။",
      ending: "နောက်တစ်ပွဲမှာ ဒီ Timing အတိုင်း စမ်းကစားကြည့်ပြီး ရလဒ်ကို Comment မှာ ပြောပြသွားပါဦး။",
    },
  },
];

export const RECAP_VOICE_PRESETS: ReadonlyArray<RecapVoicePreset> = [
  {
    id: "movie-calm",
    labelEn: "Movie Recap · Calm & Deep",
    labelMy: "Movie Recap · အေးဆေးတည်ငြိမ်",
    descEn: "Clear, measured storytelling for movie & mystery recaps",
    descMy: "ရုပ်ရှင် Recap များအတွက် နားထောင်ကောင်းပြီး တည်ငြိမ်တဲ့အသံ",
    voice: "Charon",
    style: "cinematic storytelling narrator",
    customStyle: "Speak smoothly like a popular movie recap narrator, clear pacing with short dramatic pauses before twists.",
  },
  {
    id: "anime-dramatic",
    labelEn: "Anime Recap · Intense",
    labelMy: "Anime Recap · စိတ်လှုပ်ရှားဖွယ်",
    descEn: "High-tension narration for anime fights and twists",
    descMy: "Anime တိုက်ပွဲနဲ့ အလှည့်အပြောင်းခန်းများအတွက် အရှိန်မြင့်အသံ",
    voice: "Fenrir",
    style: "dramatic suspense gaming narrator",
    customStyle: "Speak with dramatic anime recap intensity and crisp emphasis on twists and turning points.",
  },
  {
    id: "burmese-story",
    labelEn: "Burmese Storyteller · Warm",
    labelMy: "မြန်မာဇာတ်ကြောင်း · သဘာဝကျ",
    descEn: "Friendly natural tone great for Burmese recaps",
    descMy: "မြန်မာစကားပြော သဘာဝကျပြီး နားထောင်လို့ကောင်းတဲ့ ဇာတ်ကြောင်းဟန်",
    voice: "Aoede",
    style: "warm and expressive Burmese storyteller",
    customStyle: "Natural conversational Burmese storytelling pace, warm and easy to follow.",
  },
  {
    id: "gaming-hype",
    labelEn: "Gaming Clutch · Fast",
    labelMy: "Gaming Recap · မြန်ဆန်တက်ကြွ",
    descEn: "Snappy fast-recap cadence for clutch highlights",
    descMy: "Gaming Highlight နဲ့ Clutch ခန်းများအတွက် သွက်လက်တက်ကြွတဲ့အသံ",
    voice: "Puck",
    style: "energetic gaming narrator",
    customStyle: "Upbeat fast-recap pacing with crisp articulation and energetic finish.",
  },
];

export function parseRecapBeats(script: string): RecapBeats {
  const sections = script
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  return {
    hook: sections[0] ?? "",
    setup: sections[1] ?? "",
    climax: sections[2] ?? "",
    ending: sections.slice(3).join("\n\n"),
  };
}

export function serializeRecapBeats(beats: RecapBeats): string {
  return [beats.hook, beats.setup, beats.climax, beats.ending]
    .map((item) => item.trim())
    .filter(Boolean)
    .join("\n\n");
}

export function estimateRecapTeleprompterSeconds(
  baseSeconds: number,
  speedMultiplier: number,
): number {
  if (!Number.isFinite(baseSeconds) || baseSeconds <= 0) return 0;
  const clampedSpeed = Number.isFinite(speedMultiplier)
    ? Math.min(2, Math.max(0.5, speedMultiplier))
    : 1;
  return Math.max(1, Math.round(baseSeconds / clampedSpeed));
}
export function cleanRecapCaption(text: string): string {
  if (!text) return "";
  // Replaces multiple consecutive trailing punctuation marks (!, ?, . etc.) with a single one
  return text.replace(/([!?.,]+)\s*$/, (match, p1) => {
    // Keep only the last character or first character of the trailing punctuation group
    return p1.charAt(p1.length - 1);
  });
}
