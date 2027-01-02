import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowUpRight, AudioLines, BookOpen,
  Gamepad2, Sparkles, WandSparkles, Zap,
} from "lucide-react";
import { seo, useUiLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content ဖန်တီးရေး Dashboard"),
  component: Home,
});

const HERO_ARTWORK_SLIDES = [
  "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/3USAOjE5.jpg",
  "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/6CCHNHXG.jpg",
  "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/0d0Nx5pH.jpg",
];

function CrossfadeHeroArtwork() {
  const [layers, setLayers] = useState<[string, string]>([HERO_ARTWORK_SLIDES[0] ?? "", HERO_ARTWORK_SLIDES[1] ?? ""]);
  const [activeLayer, setActiveLayer] = useState(0);
  useEffect(() => {
    let nextSlide = 2;
    let activeSlot = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const nextUrl = HERO_ARTWORK_SLIDES[nextSlide % HERO_ARTWORK_SLIDES.length] ?? "";
      const preload = new Image();
      preload.onload = () => {
        const nextSlot = 1 - activeSlot;
        setLayers((current) => {
          const updated: [string, string] = [...current];
          updated[nextSlot] = nextUrl;
          return updated;
        });
        window.requestAnimationFrame(() => setActiveLayer(nextSlot));
        activeSlot = nextSlot;
        nextSlide += 1;
      };
      preload.onerror = () => { nextSlide += 1; };
      preload.src = nextUrl;
    }, 8500);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {layers.map((src, index) => (
        <img key={index} src={src} alt="" decoding="async" fetchPriority={index === 0 ? "high" : "auto"} loading={index === 0 ? "eager" : "lazy"} className={"hero-artwork-layer absolute inset-0 h-full w-full object-cover object-[center_28%] " + (activeLayer === index ? "is-active" : "")} />
      ))}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(255,255,255,.94)_0%,rgba(240,249,255,.78)_42%,rgba(224,242,254,.12)_78%,transparent_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(255,255,255,.75),transparent_55%)]" />
      <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-primary/15 blur-3xl" />
    </div>
  );
}

const TOOL_CARDS = [
  { to: "/voiceover" as const, icon: AudioLines, number: "01", titleMy: "AI Voice-over Studio", titleEn: "AI Voice-over Studio", descMy: "English Script များကို AI အသံအဖြစ် ပြောင်းပါ။", descEn: "Write English gaming scripts and turn them into AI narration.", iconTone: "linear-gradient(135deg,#ec4899,#a855f7)" },
  { to: "/encyclopedia" as const, icon: BookOpen, number: "02", titleMy: "Hero Encyclopedia", titleEn: "Hero Encyclopedia", descMy: "Honor of Kings Global Hero အချက်အလက်တွေကို ရှာဖွေပါ။", descEn: "Explore Honor of Kings Global heroes and game knowledge.", iconTone: "linear-gradient(135deg,#38bdf8,#6366f1)" },
  { to: "/video-enhancer" as const, icon: WandSparkles, number: "03", titleMy: "Video Quality Enhancer", titleEn: "Video Quality Enhancer", descMy: "Video quality ကို မြှင့်တင်ပြီး export ထုတ်ပါ။", descEn: "Enhance video quality and export in high resolution.", iconTone: "linear-gradient(135deg,#14b8a6,#22c55e)" },
];


function Home() {
  const en = useUiLanguage() === "en";
  return (
    <div className="home-dashboard space-y-5 pb-6 sm:space-y-6">
      <section className="esports-hero home-hero relative isolate min-h-[330px] overflow-hidden rounded-3xl border border-white/10 p-5 shadow-2xl shadow-black/20 sm:min-h-[360px] sm:p-7 lg:p-8">
        <CrossfadeHeroArtwork />
        <div className="relative z-10 flex min-h-[290px] flex-col justify-between sm:min-h-[310px]">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-bold tracking-[.12em] text-primary backdrop-blur sm:rounded-full sm:tracking-[.2em]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              💗 For TikTok Gameplay Creators
            </div>
            <h1 className="max-w-2xl font-display text-[2rem] font-black leading-[1.1] tracking-[-.04em] text-slate-900 sm:text-5xl lg:text-6xl sm:leading-[.98]">
              Create your next<br /><span className="anime-viral">viral</span> gameplay video
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-7 text-slate-700 sm:text-base">
              {en ? "Plan, voice-over, caption and enhance your videos — all in one beautiful studio made for creators in Myanmar." : "Plan, voice-over, caption နဲ့ enhance ကို မြန်မာ creator တွေအတွက် တစ်နေရာတည်းမှာ လုပ်ပါ။"}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/voiceover" className="esports-action group inline-flex w-full items-center justify-center gap-2 px-5 py-4 text-sm font-extrabold shadow-lg shadow-primary/15 sm:w-auto">
                <Sparkles className="h-4 w-4" /> {en ? "▶ Start Creating" : "▶ စတင်ဖန်တီးမယ်"} <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
          <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-slate-900/10 pt-5 text-xs font-bold tracking-[.15em] text-slate-700 sm:mt-5">
            <span className="inline-flex items-center gap-2"><Zap className="h-4 w-4 text-primary" /> VOICE-OVER</span>
            <span className="inline-flex items-center gap-2"><Gamepad2 className="h-4 w-4 text-cyan-300" /> HERO KNOWLEDGE</span>
          </div>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute bottom-12 right-7 z-[2] hidden h-28 w-28 items-center justify-center rounded-full border border-white/10 bg-slate-950/25 shadow-[0_0_70px_rgba(163,230,53,.1)] backdrop-blur-sm xl:flex">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border border-primary/25 bg-primary/10"><Gamepad2 className="h-9 w-9 text-primary" /></div>
        </div>
      </section>


      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="esports-kicker">YOUR CREATOR TOOLKIT</div>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">{en ? "Everything you need to level up" : "Creator တစ်ယောက်အတွက် လိုအပ်တဲ့ Tools များ"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{en ? "Choose a workspace and keep your creative momentum going." : "လုပ်ဆောင်လိုတဲ့အပိုင်းကို ရွေးပြီး ဆက်လက်ဖန်တီးလိုက်ပါ။"}</p>
          </div>
          <span className="rounded-full border border-border bg-secondary/60 px-3 py-1.5 text-xs font-bold tracking-wider text-muted-foreground">{TOOL_CARDS.length} WORKSPACES</span>
        </div>
        <div className="home-tool-grid grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {TOOL_CARDS.map((tool) => (
            <Link key={tool.to} to={tool.to} {...(tool.to === "/encyclopedia" ? { search: { game: "", hero: "" } } : {})} className="home-tool-card group flex min-h-[112px] flex-col items-center justify-center rounded-2xl border border-border/80 bg-card/70 px-3 py-3 text-center transition duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[150px] sm:py-4">
              <span className="tool-icon-chip" style={{ background: tool.iconTone }}>
                <tool.icon className="h-7 w-7" strokeWidth={1.9} />
              </span>
              <h3 className="mt-3 max-w-full text-xs font-bold leading-5 text-foreground sm:mt-4 sm:text-sm">{en ? tool.titleEn : tool.titleMy}</h3>
              <p className="mt-1 line-clamp-2 max-w-full text-xs leading-5 text-muted-foreground">{en ? tool.descEn : tool.descMy}</p>
            </Link>
          ))}
        </div>
      </section>

    </div>
  );
}
