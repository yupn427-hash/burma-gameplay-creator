import { Home, Lightbulb, Wand2, UserSearch, CalendarDays, Bookmark, Settings, Info, BookOpen, CircleHelp } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/ideas", label: "Content အိုင်ဒီယာ", icon: Lightbulb },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/editing", label: "တည်းဖြတ်ရေး အကူ", icon: Wand2 },
  { to: "/tiktok-analyzer", label: "TikTok Creator Hub", icon: UserSearch },
  { to: "/planner", label: "နေ့စဉ် တင်ရန် အစီအစဉ်", icon: CalendarDays },
  { to: "/saved", label: "သိမ်းထားသော မှတ်တမ်းများ", icon: Bookmark },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/contact", label: "Contact Us · AI အကူအညီ", icon: CircleHelp },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
