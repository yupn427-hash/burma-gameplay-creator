import { Home, Lightbulb, Wand2, UserSearch, CalendarDays, Settings, Coins, Info, CircleHelp, BookOpen, TrendingUp, Film } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/ideas", label: "Content အိုင်ဒီယာ", icon: Lightbulb },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/editing", label: "တည်းဖြတ်ရေး အကူ", icon: Wand2 },
  { to: "/gameplay-analyzer", label: "Gameplay Video Analyzer", icon: Film },
  { to: "/tiktok-analyzer", label: "TikTok Creator Hub", icon: UserSearch },
  { to: "/tiktok-discovery", label: "MOBA Video Discovery", icon: TrendingUp },
  { to: "/planner", label: "နေ့စဉ် တင်ရန် အစီအစဉ်", icon: CalendarDays },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/ai-usage", label: "AI အသုံးပြုမှုနှင့် Limit", icon: Coins },
  { to: "/contact", label: "Contact Us · AI အကူအညီ", icon: CircleHelp },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
