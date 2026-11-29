import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Bookmark, Check, ExternalLink, Gamepad2, Play, Sparkles, WandSparkles } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export const Route = createFileRoute("/tiktok-discovery")({
  head: () => ({
    meta: [
      { title: "MOBA Demo Video Lab" },
      { name: "description", content: "MOBA gameplay demo videos with AI content analysis." },
    ],
  }),
  component: Page,
});

type Demo = {
  id: string; game: "mlbb" | "hok"; gameLabel: string; title: string; creator: string;
  youtubeId: string; sourceUrl: string; category: string; categoryLabel: string;
  summary: string; hook: string; edit: string; takeaway: string;
};

const demos: Demo[] = [
  { id:"hok-team-combat", game:"hok", gameLabel:"Honor of Kings", title:"Honor of Kings Gameplay Showcase — 5v5 Team Combat", creator:"Honor of Kings", youtubeId:"XvwTsSno9vQ", sourceUrl:"https://www.youtube.com/watch?v=XvwTsSno9vQ", category:"teamfight", categoryLabel:"Team Fight / Official Showcase", summary:"တရားဝင် Gameplay Showcase ဖြစ်ပြီး 5v5 အသင်းလိုက်တိုက်ပွဲနဲ့ teamwork ကို အဓိကပြထားပါတယ်။", hook:"အသင်းနှစ်သင်း ထိပ်တိုက်တွေ့တဲ့ အခန်းနဲ့ စတင်ပါ။", edit:"Positioning နဲ့ engage အချိန်ကို ခွဲပြပါ။", takeaway:"Team fight မှာ တစ်ယောက်ချင်းစီရဲ့ အခန်းကဏ္ဍကို ရှင်းပြနိုင်ပါတယ်။" },
  { id:"mlbb-fanny-match", game:"mlbb", gameLabel:"Mobile Legends: Bang Bang", title:"This Game Lasted 30 Minutes?! — Fanny Gameplay", creator:"Official Fanzy", youtubeId:"iZzpxvwafM8", sourceUrl:"https://www.youtube.com/watch?v=iZzpxvwafM8", category:"ranked", categoryLabel:"Full Match / Ranked Gameplay", summary:"Fanny ပွဲစဉ်အပြည့် gameplay ဖြစ်ပြီး build နဲ့ emblem အကြောင်းလည်း ပါဝင်ပါတယ်။", hook:"ပွဲရဲ့ အလှည့်အပြောင်းကို teaser အဖြစ်ပြပါ။", edit:"Early, mid, late game အပိုင်းတွေ ခွဲပြပါ။", takeaway:"ပွဲစဉ်အတွင်း ဆုံးဖြတ်ချက်တွေကို အပိုင်းလိုက် ရှင်းပြနိုင်ပါတယ်။" },
  { id:"mlbb-yuzhong-comeback", game:"mlbb", gameLabel:"Mobile Legends: Bang Bang", title:"How to Carry Your Team When Everyone Is Losing — Yu Zhong", creator:"Z A X X 3 3 3", youtubeId:"0Wrcna9dtn8", sourceUrl:"https://www.youtube.com/watch?v=0Wrcna9dtn8", category:"comeback", categoryLabel:"Comeback / Clutch", summary:"အခက်အခဲရှိတဲ့ အစပိုင်းကနေ team fight နဲ့ timing အသုံးချပြီး ပြန်လည်ဦးဆောင်တဲ့ ပွဲစဉ်လို့ ဖော်ပြထားပါတယ်။", hook:"အလှည့်အပြောင်း moment နဲ့ စတင်ပါ။", edit:"မကောင်းတဲ့အခြေအနေနဲ့ comeback အချိန်ကို နှိုင်းယှဉ်ပြပါ။", takeaway:"Comeback ဖြစ်စေတဲ့ ဆုံးဖြတ်ချက်တွေကို ထုတ်နုတ်ပြနိုင်ပါတယ်။" },
  { id:"hok-chicha-build", game:"hok", gameLabel:"Honor of Kings", title:"Chicha's True Damage Is Insane — Best Build", creator:"QI JINGS", youtubeId:"Q3Nsz8kyZlg", sourceUrl:"https://www.youtube.com/watch?v=Q3Nsz8kyZlg", category:"guide", categoryLabel:"Hero Guide / Build", summary:"Chicha ရဲ့ item build၊ combo နဲ့ damage showcase ကို အဓိကထားတဲ့ video ဖြစ်ပါတယ်။", hook:"Hero ရဲ့ အဓိက combo နဲ့ စတင်ပါ။", edit:"Build နဲ့ gameplay အသုံးချမှုကို ခွဲပြပါ။", takeaway:"Build ကို ဘယ်အခြေအနေမှာ အသုံးဝင်သလဲ ရှင်းပြနိုင်ပါတယ်။" },
  { id:"hok-luna-pentakill", game:"hok", gameLabel:"Honor of Kings", title:"Gameplay Showcase — Lead Your Team to Victory", creator:"Honor of Kings", youtubeId:"9SYR_9dSMXk", sourceUrl:"https://www.youtube.com/watch?v=9SYR_9dSMXk", category:"highlight", categoryLabel:"Pentakill / Hero Highlight", summary:"Luna ရဲ့ pentakill နဲ့ counterattack အခန်းတွေ ပါဝင်တဲ့ official showcase ဖြစ်ပါတယ်။", hook:"Pentakill အခန်းကို teaser အဖြစ်ပြပါ။", edit:"Skill sequence နဲ့ counterattack ကို အစဉ်လိုက်ပြပါ။", takeaway:"အဆုံးအဖြတ်ပေးတဲ့ play ရဲ့ timing ကို ရှင်းပြနိုင်ပါတယ်။" },
];
function Page() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [game, setGame] = useState("all");
  const [category, setCategory] = useState("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const en = language === "en";

  useEffect(() => {
    const sync = () => setLanguage(getCreatorPreferences().language);
    sync();
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("bgc:demo-video-saved:v1") ?? "[]");
      setSaved(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
    } catch { setSaved([]); }
    window.addEventListener("bgc-language-change", sync);
    window.addEventListener("bgc:preferences-updated", sync);
    return () => {
      window.removeEventListener("bgc-language-change", sync);
      window.removeEventListener("bgc:preferences-updated", sync);
    };
  }, []);

  const visibleDemos = useMemo(
    () => demos.filter(d => (game === "all" || d.game === game) && (category === "all" || d.category === category)),
    [game, category],
  );
  useEffect(() => { setActiveIndex(0); }, [game, category]);
  useEffect(() => {
    if (paused || visibleDemos.length < 2) return;
    const timer = window.setInterval(() => setActiveIndex(i => (i + 1) % visibleDemos.length), 30000);
    return () => window.clearInterval(timer);
  }, [paused, visibleDemos.length, game, category]);

  const current = visibleDemos[activeIndex];
  const move = (step: number) => setActiveIndex(i => (i + step + visibleDemos.length) % visibleDemos.length);
  const toggleSave = (demo: Demo) => {
    const next = saved.includes(demo.id) ? saved.filter(id => id !== demo.id) : [...saved, demo.id];
    setSaved(next);
    try { localStorage.setItem("bgc:demo-video-saved:v1", JSON.stringify(next)); } catch { /* optional storage */ }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="MOBA Demo Video Lab" desc={en ? "AI-curated MOBA videos, automatically rotated and classified by format." : "AI က ရွေးချယ်ထားတဲ့ MOBA Video တွေကို အမျိုးအစားခွဲပြီး အလှည့်ကျပြသပေးပါတယ်။"} />
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-primary"><Sparkles className="h-4 w-4" />{en ? "CURATED VIDEO ROTATION" : "ရွေးချယ်ထားသော Video များ"}</div>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">{en ? "AUTO ROTATE · 30 SEC" : "စက္ကန့် ၃၀ တိုင်း အလှည့်ကျ"}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium">{en ? "Game" : "ဂိမ်း"}
            <select className="field" value={game} onChange={e => setGame(e.target.value)}>
              <option value="all">{en ? "All games" : "ဂိမ်းအားလုံး"}</option>
              <option value="mlbb">Mobile Legends: Bang Bang</option>
              <option value="hok">Honor of Kings</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">{en ? "Video type" : "Video အမျိုးအစား"}
            <select className="field" value={category} onChange={e => setCategory(e.target.value)}>
              <option value="all">{en ? "All types" : "အမျိုးအစားအားလုံး"}</option>
              <option value="highlight">{en ? "Highlights / Montage" : "Highlight / Montage"}</option>
              <option value="ranked">{en ? "Full match / Ranked" : "ပွဲစဉ်အပြည့် / Ranked"}</option>
              <option value="comeback">{en ? "Comeback / Clutch" : "Comeback / အဆုံးအဖြတ်ကစားကွက်"}</option>
              <option value="guide">{en ? "Hero guide / Build" : "Hero Guide / Build"}</option>
              <option value="teamfight">{en ? "Team fight / Esports" : "Team Fight / Esports"}</option>
            </select>
          </label>
        </div>
      </section>
      {current ? (
        <article className="panel min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{current.gameLabel}</p>
              <h2 className="mt-1 text-lg font-bold">{current.title}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{en ? "Creator / Channel" : "ဖန်တီးသူ / Channel"}: {current.creator}</p>
            </div>
            <button type="button" className={`btn ${saved.includes(current.id) ? "btn-primary" : "btn-secondary"} shrink-0`} onClick={() => toggleSave(current)}>
              {saved.includes(current.id) ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              {saved.includes(current.id) ? (en ? "Saved" : "သိမ်းပြီး") : (en ? "Save" : "သိမ်းရန်")}
            </button>
          </div>
          <div className="aspect-video overflow-hidden rounded-xl bg-black">
            <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${current.youtubeId}`} title={current.title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="rounded-full bg-secondary px-2.5 py-1 font-semibold text-secondary-foreground">{current.categoryLabel}</span>
            <a className="inline-flex items-center gap-1 text-primary hover:underline" href={current.sourceUrl} target="_blank" rel="noreferrer"><Play className="h-3.5 w-3.5" />{en ? "Original video" : "မူရင်း Video"}<ExternalLink className="h-3 w-3" /></a>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{current.summary}</p>
          <div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[.04] p-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-primary"><WandSparkles className="h-4 w-4" />{en ? "Format analysis" : "Video အမျိုးအစား သုံးသပ်ချက်"}</h3>
            <div className="space-y-2 text-xs leading-5">
              <p><strong>{en ? "Opening hook" : "အစပိုင်း Hook"}:</strong> {current.hook}</p>
              <p><strong>{en ? "Editing style" : "Editing ပုံစံ"}:</strong> {current.edit}</p>
              <p><strong>{en ? "Creator takeaway" : "အသုံးချနိုင်မည့် အချက်"}:</strong> {current.takeaway}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-xs tabular-nums text-muted-foreground">{activeIndex + 1} / {visibleDemos.length}</span>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" type="button" onClick={() => setPaused(v => !v)}>{paused ? (en ? "Resume rotation" : "အလှည့်ကျ ပြန်စရန်") : (en ? "Pause rotation" : "ခဏရပ်ရန်")}</button>
              <button className="btn btn-secondary" type="button" onClick={() => move(-1)}>{en ? "Previous" : "နောက်ပြန်"}</button>
              <button className="btn btn-primary" type="button" onClick={() => move(1)}>{en ? "Next video" : "နောက် Video"} <Play className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </article>
      ) : <div className="panel py-10 text-center text-sm text-muted-foreground">{en ? "No videos match this filter yet." : "ဒီရွေးချယ်မှုနဲ့ ကိုက်ညီတဲ့ Video မရှိသေးပါ။"}</div>}
      <div className="rounded-xl border border-sky-400/20 bg-sky-400/[.06] p-3 text-xs leading-5 text-muted-foreground">
        <div className="mb-1 flex items-center gap-2 font-bold text-sky-300"><Sparkles className="h-4 w-4" />{en ? "About this feed" : "Video Feed အကြောင်း"}</div>
        {en ? "This is a curated demo library that rotates locally. Video categories are editorial labels based on public titles and descriptions, not official platform rankings. It is not a live TikTok trend feed." : "ဒီစာရင်းဟာ ရွေးချယ်စုစည်းထားတဲ့ Demo Video စာကြည့်တိုက်ဖြစ်ပြီး အလှည့်ကျပြသပါတယ်။ အမျိုးအစားတွေကို အများပြည်သူမြင်နိုင်တဲ့ ခေါင်းစဉ်နဲ့ ဖော်ပြချက်အပေါ် အခြေခံခွဲထားတာဖြစ်ပြီး တရားဝင် Viral Ranking သို့မဟုတ် TikTok Live Trend Feed မဟုတ်ပါ။"}
      </div>
    </div>
  );
}
