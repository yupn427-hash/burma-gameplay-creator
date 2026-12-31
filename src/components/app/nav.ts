import { Home, Sparkles, Settings, Info, CircleHelp, BookOpen, AudioLines, WandSparkles } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/ideas", label: "Gaming Creator Studio", icon: Sparkles },
  { to: "/voiceover", label: "AI Voice-over Studio", icon: AudioLines },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/video-enhancer", label: "Video Quality Enhancer", icon: WandSparkles },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/contact", label: "Contact Us · AI အကူအညီ", icon: CircleHelp },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
