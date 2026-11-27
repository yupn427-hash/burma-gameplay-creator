import { Home, ScanSearch, Sparkles, Scissors, Clapperboard, Lightbulb, Hash, Wand2, UserSearch, TrendingUp, CalendarDays, Settings } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/analyzer", label: "ဂိမ်းဗီဒီယို ခွဲခြမ်းစိတ်ဖြာ", icon: ScanSearch },
  { to: "/highlights", label: "Highlight အလိုအလျောက်ရှာ", icon: Sparkles },
  { to: "/manual-highlights", label: "Highlight ကိုယ်တိုင်ရွေး", icon: Scissors },
  { to: "/review", label: "ပြီးဆုံးဗီဒီယို စစ်ဆေး", icon: Clapperboard },
  { to: "/ideas", label: "Content အိုင်ဒီယာ", icon: Lightbulb },
  { to: "/captions", label: "Caption နှင့် Hashtag", icon: Hash },
  { to: "/editing", label: "တည်းဖြတ်ရေး အကူ", icon: Wand2 },
  { to: "/tiktok-analyzer", label: "TikTok အကောင့် စစ်ဆေး", icon: UserSearch },
  { to: "/growth", label: "TikTok တိုးတက်ရေး", icon: TrendingUp },
  { to: "/planner", label: "နေ့စဉ် တင်ရန် အစီအစဉ်", icon: CalendarDays },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
] as const;
