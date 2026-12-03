import React from 'react';
import { Home, Video, Sparkles, Clock, Film, Lightbulb, Hash, Edit3, TrendingUp, Settings, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';

export type NavSection =
  | 'home'
  | 'analyzer'
  | 'highlights'
  | 'timestamps'
  | 'reviewer'
  | 'ideas'
  | 'captions'
  | 'editor'
  | 'tiktok'
  | 'growth'
  | 'planner'
  | 'settings';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
}

const navItems = [
  { id: 'home' as NavSection, label: 'ပင်မစာမျက်နှာ (Home)', icon: Home },
  { id: 'analyzer' as NavSection, label: 'ဗီဒီယို သုံးသပ်စစ်ဆေးသူ', icon: Video },
  { id: 'highlights' as NavSection, label: 'အလိုအလျောက် ပေါ်လွင်ချက်များ', icon: Sparkles },
  { id: 'timestamps' as NavSection, label: 'အချိန်အညွှန်း ရွေးချယ်မှု', icon: Clock },
  { id: 'reviewer' as NavSection, label: 'နောက်ဆုံးဗီဒီယို သုံးသပ်ချက်', icon: Film },
  { id: 'ideas' as NavSection, label: 'ဂိမ်းအကြောင်းအရာ အကြံဉာဏ်များ', icon: Lightbulb },
  { id: 'captions' as NavSection, label: 'စာသားနှင့် ဟက်ရှ์တက်များ', icon: Hash },
  { id: 'editor' as NavSection, label: 'တည်းဖြတ်ရေး လက်ထောက်', icon: Edit3 },
  { id: 'tiktok' as NavSection, label: 'TikTok အကောင့် စစ်ဆေးချက်', icon: TrendingUp },
  { id: 'growth' as NavSection, label: 'TikTok ကြီးထွားရေး အကြံပေး', icon: Shield },
  { id: 'planner' as NavSection, label: 'နေ့စဉ် တင်မည့်အချိန်ဇယား', icon: Clock },
  { id: 'settings' as NavSection, label: 'ဆက်တင်များ (Settings)', icon: Settings },
];

export function Sidebar({ activeSection, onSelectSection }: SidebarProps) {
  return (
    <aside className="w-64 bg-slate-950 border-r border-slate-800 flex flex-col h-screen sticky top-0">
      <div className="p-6 border-b border-slate-800/80">
        <h1 className="text-lg font-bold text-white flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-primary inline-block" />
          MY GAMING AI
        </h1>
        <p className="text-xs text-slate-400 mt-1">မြန်မာဂိမ်းအေဂျင်စီလက်ထောက်</p>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectSection(item.id)}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left",
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="p-4 border-t border-slate-800 text-xs text-slate-500 text-center">
        16:9 Landscape Enforced
      </div>
    </aside>
  );
}
