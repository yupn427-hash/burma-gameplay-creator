import { Home, Sparkles, UserSearch, CalendarDays, Settings, Coins, Info, CircleHelp, BookOpen, TrendingUp, BrainCircuit, AudioLines } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/ideas", label: "Gaming Creator Studio", icon: Sparkles },
  { to: "/voiceover", label: "AI Voice-over Studio", icon: AudioLines },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/tiktok-analyzer", label: "TikTok Creator Hub", icon: UserSearch },
  { to: "/tiktok-discovery", label: "MOBA Video Discovery", icon: TrendingUp },
  { to: "/planner", label: "နေ့စဉ် တင်ရန် အစီအစဉ်", icon: CalendarDays },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/ai-usage", label: "AI အသုံးပြုမှုနှင့် Limit", icon: Coins },
  { to: "/ai-learning-memory", label: "AI Learning Memory", icon: BrainCircuit },
  { to: "/contact", label: "Contact Us · AI အကူအညီ", icon: CircleHelp },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
