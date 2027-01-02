import { Home, Settings, Info, BookOpen, AudioLines, WandSparkles } from "lucide-react";
export const nav = [
  { to: "/", label: "ပင်မ Dashboard", icon: Home },
  { to: "/voiceover", label: "AI Voice-over Studio", icon: AudioLines },
  { to: "/encyclopedia", label: "Hero Encyclopedia", icon: BookOpen },
  { to: "/video-enhancer", label: "Video Quality Enhancer", icon: WandSparkles },
  { to: "/settings", label: "ဆက်တင်", icon: Settings },
  { to: "/about", label: "About — အကြောင်းအရာ", icon: Info },
] as const;
