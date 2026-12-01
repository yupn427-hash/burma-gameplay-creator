import { Home, Sparkles, Settings, Coins, Info, CircleHelp, BookOpen, BrainCircuit, AudioLines, Captions } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/ideas", label: "Gaming Creator Studio", icon: Sparkles },
  { to: "/voiceover", label: "AI Voice-over Studio", icon: AudioLines },\n  { to: "/subtitle-studio", label: "AI Subtitle Studio", icon: Captions },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/ai-usage", label: "AI အသုံးပြုမှုနှင့် Limit", icon: Coins },
  { to: "/ai-learning-memory", label: "AI Learning Memory", icon: BrainCircuit },
  { to: "/contact", label: "Contact Us · AI အကူအညီ", icon: CircleHelp },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
