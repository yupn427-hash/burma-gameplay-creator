import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Activity, Clock3, ExternalLink, Gamepad2, LockKeyhole, Sparkles, TrendingUp } from "lucide-react";
import { PageHeader, seo } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export const Route = createFileRoute("/tiktok-discovery")({
  head: () => seo("TikTok MOBA Discovery", "TikTok ပေါ်ရှိ MOBA ဂိမ်းဗီဒီယို Trend များကို ရှာဖွေသုံးသပ်ရန်"),
  component: Page,
});
const games = [
  { value: "all", label: "All MOBA Games" },
  { value: "mlbb", label: "Mobile Legends: Bang Bang" },
  { value: "hok", label: "Honor of Kings" },
  { value: "lol", label: "League of Legends" },
  { value: "dota2", label: "Dota 2" },
];
const periods = [{ value: "1DAY", label: "24 နာရီ" }, { value: "7DAY", label: "၇ ရက်" }, { value: "30DAY", label: "၃၀ ရက်" }];

function Page() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [game, setGame] = useState("all");
  const [period, setPeriod] = useState("7DAY");
  const en = language === "en";
  useEffect(() => {
    const sync = () => setLanguage(getCreatorPreferences().language);
    sync();
    window.addEventListener("bgc-language-change", sync);
    window.addEventListener("bgc:preferences-updated", sync);
    return () => {
      window.removeEventListener("bgc-language-change", sync);
      window.removeEventListener("bgc:preferences-updated", sync);
    };
  }, []);
  return (
    <div className="space-y-5">
      <PageHeader title="TikTok MOBA Discovery" desc={en ? "Discover trending MOBA gameplay formats and learn from public TikTok video examples." : "TikTok ပေါ်က MOBA Gameplay Trend တွေနဲ့ လူကြိုက်များတဲ့ Video ပုံစံတွေကို ရှာဖွေသုံးသပ်ရန်။"} />
      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-primary"><TrendingUp className="h-4 w-4" /> {en ? "DISCOVERY FILTERS" : "ရှာဖွေမှု စစ်ထုတ်ချက်များ"}</div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-[10px] font-bold text-amber-300"><LockKeyhole className="h-3 w-3" /> {en ? "API ACCESS NEEDED" : "API Access လိုအပ်နေသည်"}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">{en ? "MOBA game" : "MOBA ဂိမ်း"}
            <select className="field" value={game} onChange={(e) => setGame(e.target.value)}>{games.map((item) => <option key={item.value} value={item.value}>{item.value === "all" && !en ? "MOBA ဂိမ်းအားလုံး" : item.label}</option>)}</select>
          </label>
          <label className="space-y-1 text-sm font-medium">{en ? "Trending period" : "Trend ကာလ"}
            <select className="field" value={period} onChange={(e) => setPeriod(e.target.value)}>{periods.map((item) => <option key={item.value} value={item.value}>{en ? ({ "1DAY": "Last 24 hours", "7DAY": "Last 7 days", "30DAY": "Last 30 days" } as Record<string, string>)[item.value] : item.label}</option>)}</select>
          </label>
        </div>
        <div className="rounded-xl border border-border/70 bg-background/40 p-4">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Activity className="h-5 w-5" /></div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold">{en ? "Live discovery is not connected yet" : "Live Discovery ကို မချိတ်ဆက်ရသေးပါ"}</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "The filters are ready, but TikTok's official Discovery API requires approved access and an authorized account. No sample metrics are shown as real trends." : "Filter တွေကို အဆင်သင့်ပြင်ထားပြီးပါပြီ။ TikTok ရဲ့ Official Discovery API အသုံးပြုဖို့ Access ခွင့်ပြုချက်နဲ့ အတည်ပြုထားတဲ့ Account လိုအပ်ပါတယ်။ Demo အချက်အလက်တွေကို Live Trend အဖြစ် မဖော်ပြထားပါ။"}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <a className="btn btn-primary inline-flex items-center gap-2" href="https://business-api.tiktok.com/portal/docs" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> {en ? "TikTok API documentation" : "TikTok API လမ်းညွှန်"}</a>
            <a className="btn btn-secondary inline-flex items-center gap-2" href="https://business-api.tiktok.com/" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> TikTok for Business</a>
          </div>
        </div>
      </section>
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="panel flex items-center gap-3"><Gamepad2 className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">{en ? "Game filter" : "ဂိမ်းစစ်ထုတ်မှု"}</p><p className="text-sm font-bold">{games.find((x) => x.value === game)?.label}</p></div></div>
        <div className="panel flex items-center gap-3"><Clock3 className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">{en ? "Time range" : "အချိန်ကာလ"}</p><p className="text-sm font-bold">{periods.find((x) => x.value === period)?.label}</p></div></div>
        <div className="panel flex items-center gap-3"><Sparkles className="h-5 w-5 text-primary" /><div><p className="text-xs text-muted-foreground">{en ? "Connection" : "ချိတ်ဆက်မှု"}</p><p className="text-sm font-bold text-amber-300">{en ? "Waiting for API approval" : "API ခွင့်ပြုချက် စောင့်ဆိုင်းနေသည်"}</p></div></div>
      </section>
      <section className="panel space-y-2">
        <h2 className="text-sm font-bold">{en ? "What appears after activation?" : "API ချိတ်ဆက်ပြီးနောက် မြင်ရမည့်အရာများ"}</h2>
        <ul className="list-inside list-disc space-y-1.5 text-xs leading-5 text-muted-foreground">
          <li>{en ? "Trending videos grouped by MOBA game and hashtag." : "MOBA ဂိမ်းနဲ့ Hashtag အလိုက် Trend ဖြစ်နေတဲ့ Video များ။"}</li>
          <li>{en ? "Views, likes, comments, and shares when provided by the API." : "API က ပြန်ပေးတဲ့ Views၊ Likes၊ Comments နဲ့ Shares အချက်အလက်များ။"}</li>
          <li>{en ? "Video links and AI analysis of hooks, editing patterns, and content ideas." : "Video Link များနဲ့ Hook၊ Editing ပုံစံ၊ Content Idea တို့ကို AI ဖြင့် သုံးသပ်ပေးမှု။"}</li>
        </ul>
      </section>
    </div>
  );
}
