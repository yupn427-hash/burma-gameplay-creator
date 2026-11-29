import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useState } from "react";
import { nav } from "@/components/app/nav";
import { Lightbulb, Wand2, TrendingUp, Facebook, ArrowUpRight, BookOpen, Gamepad2, Target, Zap, ShieldCheck, X, Sparkles } from "lucide-react";
import { seo, useUiLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content နှင့် TikTok တိုးတက်ရေး Dashboard"),
  component: Home,
});

const mainFeatures = [
  { icon: Lightbulb, tag: "IDEA LAB", title: "Content အိုင်ဒီယာ", description: "သင့်ဂိမ်းနဲ့ကိုက်ညီတဲ့ ထူးခြားတဲ့ Gameplay Video အိုင်ဒီယာတွေ ဖန်တီးပါ။", to: "/ideas", action: "အိုင်ဒီယာ ရယူရန်", number: "01" },
  { icon: BookOpen, tag: "HERO INTEL", title: "Hero Encyclopedia", description: "ဂိမ်းအမျိုးအစားစုံက Hero တွေရဲ့ အချက်အလက်တွေကို လေ့လာပါ။", to: "/encyclopedia", action: "Hero ရှာဖွေရန်", number: "02" },
  { icon: Wand2, tag: "EDIT SUITE", title: "တည်းဖြတ်ရေး အကူ", description: "Editing flow၊ Hook နဲ့ Video storytelling အတွက် အကြံဉာဏ်ရယူပါ။", to: "/editing", action: "အကူအညီ ရယူရန်", number: "03" },
  { icon: TrendingUp, tag: "GROWTH OPS", title: "TikTok တိုးတက်ရေး", description: "Content Strategy နဲ့ လုပ်ဆောင်ရမယ့် အစီအစဉ်တွေ ရယူပါ။", to: "/growth", action: "အစီအစဉ် ရယူရန်", number: "04" },
];

type MascotPose = "wave" | "think" | "create" | "cheer";

function GamingMascot({ pose = "wave", compact = false }: { pose?: MascotPose; compact?: boolean }) {
  const mascotId = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 180 190" role="img" aria-label="Cute blue and purple gaming mascot" className={compact ? "gaming-mascot-svg gaming-mascot-compact" : "gaming-mascot-svg"}>
      <defs>
        <linearGradient id={`${mascotId}-body`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#60d8ff"/><stop offset=".52" stopColor="#6685ff"/><stop offset="1" stopColor="#a46bff"/></linearGradient>
        <linearGradient id={`${mascotId}-belly`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f4f8ff"/><stop offset="1" stopColor="#cbd8ff"/></linearGradient>
      </defs>
      <ellipse cx="90" cy="174" rx="48" ry="8" fill="#6d73ff" opacity=".2"/>
      <g className="mascot-float">
        <path d="M49 48 37 26q-3-7 5-8l25 17M131 48l12-22q4-7-4-8l-25 17" fill="#778cff" stroke="#b7c7ff" strokeWidth="4" strokeLinecap="round"/>
        <rect x="39" y="35" width="102" height="92" rx="34" fill={`url(#${mascotId}-body)`} stroke="#c6d6ff" strokeWidth="3"/>
        <path d="M57 91q0-22 33-22t33 22v18q-33 17-66 0z" fill={`url(#${mascotId}-belly)`}/>
        <rect x="55" y="56" width="70" height="34" rx="16" fill="#101b42"/>
        <ellipse className="mascot-eye" cx="75" cy="72" rx="5" ry="7" fill="#8ff5ff"/><ellipse className="mascot-eye mascot-eye-delay" cx="105" cy="72" rx="5" ry="7" fill="#c9a2ff"/>
        <path d="M82 83q8 7 16 0" fill="none" stroke="#8cecff" strokeWidth="2.5" strokeLinecap="round"/>
        <path d="M49 104 34 117q-5 5 0 10l15 4" fill="none" stroke="#8ba5ff" strokeWidth="12" strokeLinecap="round" className={pose === "wave" || pose === "cheer" ? "mascot-wave-arm" : ""}/>
        <path d="M131 104 146 117q5 5 0 10l-15 4" fill="none" stroke="#8ba5ff" strokeWidth="12" strokeLinecap="round"/>
        <rect x="62" y="125" width="22" height="24" rx="9" fill="#657dff"/><rect x="96" y="125" width="22" height="24" rx="9" fill="#657dff"/>
        <path d="M67 139h12m-6-6v12M103 138h10" stroke="#d9e5ff" strokeWidth="2.5" strokeLinecap="round"/>
        {pose === "think" && <g className="mascot-spark"><circle cx="145" cy="35" r="12" fill="#b28aff"/><path d="M145 27v16m-8-8h16" stroke="white" strokeWidth="2.5" strokeLinecap="round"/></g>}
        {pose === "create" && <path d="m147 29 3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#9bf4ff" className="mascot-spark"/>}
        {pose === "cheer" && <path d="m30 38 3 7 7 3-7 3-3 7-3-7-7-3 7-3zM148 54l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#c6a0ff" className="mascot-spark"/>}
      </g>
    </svg>
  );
}

function Home() {
  const en = useUiLanguage() === "en";
  const [mascotHintOpen, setMascotHintOpen] = useState(false);
  const featureText: Record<string, { title: string; description: string; action: string }> = en ? {
    "/ideas": { title: "Content Ideas", description: "Create distinctive gameplay video ideas for your game.", action: "Generate ideas" },
    "/encyclopedia": { title: "Hero Encyclopedia", description: "Explore heroes and characters across different games.", action: "Find a hero" },
    "/captions": { title: "Captions & Hashtags", description: "Create engaging captions and relevant hashtags.", action: "Create captions" },
    "/editing": { title: "Editing Assistant", description: "Get advice on editing flow, hooks, and video storytelling.", action: "Get help" },
    "/growth": { title: "TikTok Growth", description: "Get content strategy ideas and practical next steps.", action: "Get a plan" },
  } : {};
  const [routeUsage, setRouteUsage] = useState<Record<string, number>>({});
  useEffect(() => {
    const loadUsage = () => {
      try {
        const stored = JSON.parse(localStorage.getItem("bgc:route-usage:v1") ?? "{}") as Record<string, number>;
        setRouteUsage(stored);
      } catch {
        setRouteUsage({});
      }
    };
    loadUsage();
    window.addEventListener("bgc:route-usage-updated", loadUsage);
    window.addEventListener("storage", loadUsage);
    return () => {
      window.removeEventListener("bgc:route-usage-updated", loadUsage);
      window.removeEventListener("storage", loadUsage);
    };
  }, []);
  const quickAccessItems = useMemo(() => nav
    .filter((item) => item.to !== "/" && item.to !== "/about")
    .map((item) => ({ ...item, visits: Math.max(0, Number(routeUsage[item.to]) || 0) }))
    .filter((item) => item.visits > 0)
    .sort((a, b) => b.visits - a.visits || nav.findIndex((n) => n.to === a.to) - nav.findIndex((n) => n.to === b.to))
    .slice(0, 4), [routeUsage]);

  return (
    <div className="space-y-8">
      <section className="esports-hero relative p-6 sm:p-9 lg:p-11">
        <div className="relative z-10 max-w-[86%] sm:max-w-[58%]">
          <h1 className="mt-5 font-display text-3xl font-black leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
            PLAY HARD.<br /><span className="text-primary">CREATE</span> SMART.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
            {en ? "An AI command center for gameplay creators. Manage complete content packages, editing, and creator growth in one place." : "Gameplay Creator တွေအတွက် AI Command Center။ Idea၊ Script၊ Caption၊ Hashtag နဲ့ Platform အလိုက် Content များကို တစ်နေရာတည်းမှာ ဖန်တီးစီမံလိုက်ပါ။"}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link to="/ideas" className="esports-action"> <Zap className="h-4 w-4" /> {en ? "Start creating" : "စတင်ဖန်တီးမယ်"} <ArrowUpRight className="h-4 w-4" /></Link>
            <Link to="/encyclopedia" className="esports-outline inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-foreground"><Gamepad2 className="h-4 w-4 text-primary" /> {en ? "Hero Database" : "Hero Database"}</Link>
          </div>
        </div>
        <div className="pointer-events-none absolute bottom-2 right-1 w-24 opacity-70 sm:bottom-auto sm:right-5 sm:top-1/2 sm:w-48 sm:-translate-y-1/2 sm:opacity-100 lg:right-12 lg:w-56" aria-hidden="true"><GamingMascot pose="wave" /><div className="mascot-orbit" /></div>
        <div aria-hidden="true" className="relative z-10 mt-8 flex items-center gap-3 border-t border-white/10 pt-5 sm:mt-10">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary shadow-[0_0_24px_rgba(163,230,53,0.12)] sm:h-14 sm:w-14">
            <Lightbulb className="h-6 w-6 sm:h-7 sm:w-7" />
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-400/10 text-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.10)] sm:h-14 sm:w-14">
            <Gamepad2 className="h-6 w-6 sm:h-7 sm:w-7" />
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-400/25 bg-violet-400/10 text-violet-300 shadow-[0_0_24px_rgba(167,139,250,0.10)] sm:h-14 sm:w-14">
            <TrendingUp className="h-6 w-6 sm:h-7 sm:w-7" />
          </div>
          <div className="ml-1 h-px flex-1 bg-gradient-to-r from-primary/40 via-cyan-400/25 to-transparent" />
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><div className="esports-kicker">YOUR LOADOUT</div><h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">CREATOR TOOLKIT</h2><p className="mt-1 text-sm text-muted-foreground">{en ? "Choose the tools you need to create content." : "ဖန်တီးမှုအတွက် လိုအပ်တဲ့ Tools တွေကို ရွေးချယ်ပါ။"}</p></div>
          <span className="rounded-md border border-border bg-white/[.025] px-3 py-1.5 font-display text-[10px] font-bold tracking-widest text-muted-foreground">04 CORE TOOLS</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {mainFeatures.map((feature) => (
            <article key={feature.to} className="esports-panel group flex min-h-[220px] flex-col p-5">
              <div className="flex items-start justify-between">
                <div className="esports-icon"><feature.icon className="h-5 w-5" /></div>
                <span className="font-display text-2xl font-black text-white/10">{feature.number}</span>
              </div>
              <p className="mt-5 font-display text-[9px] font-bold tracking-[.2em] text-primary/80">{feature.tag}</p>
              <h3 className="mt-1 text-base font-bold text-foreground">{featureText[feature.to]?.title ?? feature.title}</h3>
              <p className="mt-2 flex-1 text-xs leading-6 text-muted-foreground">{featureText[feature.to]?.description ?? feature.description}</p>
              <Link to={feature.to} className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-primary transition-all group-hover:gap-3">{featureText[feature.to]?.action ?? feature.action}<ArrowUpRight className="h-3.5 w-3.5" /></Link>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
        <div className="esports-panel p-5 sm:p-6">
          <div className="esports-kicker">MISSION BRIEFING</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "Content Creation Workflow" : "Content ဖန်တီးမှု Workflow"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Build your creator workflow step by step." : "အဆင့်လိုက်လုပ်ဆောင်ပြီး ကိုယ့်ရဲ့ Creator Workflow ကို တည်ဆောက်ပါ။"}</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            <li className="esports-step guide-mascot-step"><div className="guide-mascot"><GamingMascot pose="think" compact /></div><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 01</span><Target className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Choose a topic" : "အကြောင်းအရာ ရွေးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Set your game and goal." : "ဂိမ်းနဲ့ ရည်ရွယ်ချက် သတ်မှတ်ပါ။"}</p></li>
            <li className="esports-step guide-mascot-step"><div className="guide-mascot"><GamingMascot pose="create" compact /></div><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 02</span><Zap className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Use AI assistance" : "AI အကူအညီယူပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Create ideas, scripts, captions, and hashtags in one workflow." : "Idea၊ Script၊ Caption နဲ့ Hashtag ကို တစ်နေရာတည်း ဖန်တီးပါ။"}</p></li>
            <li className="esports-step guide-mascot-step"><div className="guide-mascot"><GamingMascot pose="cheer" compact /></div><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 03</span><ShieldCheck className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Review and publish" : "စစ်ဆေးပြီး ထုတ်ဝေပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Review and save your results." : "ရလဒ်ကို ပြန်စစ်ပြီး သိမ်းဆည်းပါ။"}</p></li>
          </ol>
        </div>
        <div className="esports-panel flex flex-col p-5 sm:p-6">
          <div className="esports-kicker">QUICK ACCESS</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "Your Workspace" : "သင့် Workspace"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Quickly open your frequently used tools." : "နေ့စဉ်အသုံးများတဲ့ နေရာတွေကို အမြန်ဖွင့်ပါ။"}</p>
          <div className="mt-5 grid flex-1 grid-cols-2 gap-2">
            {quickAccessItems.length > 0 ? quickAccessItems.map((item) => (
              <Link key={item.to} to={item.to} className="esports-outline flex min-w-0 items-center gap-2 p-3 text-xs font-semibold text-foreground">
                <item.icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{en ? ({
                  "/ideas": "Content Studio", "/encyclopedia": "Hero Encyclopedia", "/editing": "Editing Assistant",
                  "/tiktok-analyzer": "TikTok Creator Hub", "/planner": "Content Planner", "/saved": "Saved Results", "/settings": "Settings",
                } as Record<string, string>)[item.to] ?? item.label : item.label}</span>
                <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary">{item.visits}</span>
              </Link>
            )) : (
              <p className="col-span-2 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">
                {en ? "No usage history yet. Open a tool from the menu and it will appear here automatically." : "အသုံးပြုမှုမှတ်တမ်း မရှိသေးပါ။ Menu ထဲက Tool တွေကို ဝင်သုံးပြီးနောက် ဒီနေရာမှာ အလိုအလျောက် ပေါ်လာပါမယ်။"}
              </p>
            )}
          </div>
          <p className="mt-3 text-[10px] text-muted-foreground">{en ? "Ranked by visits on this browser · Top 4" : "ဒီ Browser မှာ ဝင်ရောက်အသုံးပြုမှုအလိုက် စီထားသည် · ထိပ်ဆုံး ၄ ခု"}</p>
        </div>
      </section>


      <button type="button" aria-label={en ? "Open mascot assistant" : "Mascot အကူအညီဖွင့်ရန်"} aria-expanded={mascotHintOpen} onClick={() => setMascotHintOpen((value) => !value)} className="mascot-corner fixed bottom-5 right-5 z-40 grid h-[76px] w-[76px] place-items-center rounded-full border border-violet-300/30 bg-slate-950/90 shadow-[0_10px_35px_rgba(90,90,255,.3)] transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300">
        <GamingMascot pose="wave" compact />
      </button>
      {mascotHintOpen && <div className="mascot-hint fixed bottom-24 right-5 z-40 w-[min(290px,calc(100vw-2.5rem))] rounded-2xl border border-violet-300/25 bg-slate-950/95 p-4 text-sm text-white shadow-2xl">
        <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 font-bold"><Sparkles className="h-4 w-4 text-cyan-300" />{en ? "Contact Us" : "ဆက်သွယ်ရန် (Contact Us)"}</span><button type="button" onClick={() => setMascotHintOpen(false)} aria-label={en ? "Close" : "ပိတ်ရန်"} className="rounded-lg p-1 text-slate-300 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
        <p className="mt-2 leading-6 text-slate-300">{en ? "Questions or suggestions? Reach out through our social channels." : "မေးခွန်းများ၊ အကြံပြုချက်များရှိပါက အောက်ပါ Social Channel များမှ ဆက်သွယ်နိုင်ပါတယ်။"}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/15 px-3 py-2 font-bold text-cyan-300 hover:bg-white/10">Facebook <ArrowUpRight className="inline h-3.5 w-3.5" /></a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/15 px-3 py-2 font-bold text-cyan-300 hover:bg-white/10">TikTok <ArrowUpRight className="inline h-3.5 w-3.5" /></a>
        </div>
      </div>}

      <section className="esports-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div><div className="esports-kicker">COMMUNITY LINKS</div><h2 className="mt-2 font-bold">{en ? "Connect with the Creator Community" : "Creator Community နဲ့ ချိတ်ဆက်ပါ"}</h2><p className="mt-1 text-xs text-muted-foreground">{en ? "Send questions and suggestions through social platforms." : "မေးမြန်းချက်များနဲ့ အကြံပြုချက်များကို Social Platform များမှ ပေးပို့နိုင်ပါတယ်။"}</p></div>
        <div className="flex flex-wrap gap-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><Facebook className="h-4 w-4 text-primary" />Facebook</a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><span className="font-bold">♪</span>TikTok</a>
        </div>
      </section>
    </div>
  );
}
