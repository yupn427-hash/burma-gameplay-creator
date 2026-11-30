import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { nav } from "@/components/app/nav";
import { Lightbulb, Wand2, UserSearch, Facebook, ArrowUpRight, BookOpen, Gamepad2, Target, Zap, ShieldCheck, Sparkles, RefreshCw, TrendingUp } from "lucide-react";
import { seo, useUiLanguage } from "@/components/app/ui";
import { getHomeGameSpotlight, type HomeGameSpotlightItem } from "@/lib/services";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content နှင့် TikTok တိုးတက်ရေး Dashboard"),
  component: Home,
});


const HERO_ARTWORK_SLIDES = [
  // Rotate the homepage banner across all four supported MOBA games.
  "https://raw.githubusercontent.com/Sparkies01/Splash/main/Nana/Mistbender%20Nana.png",
  "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crystal_maiden.png",
  "https://game.gtimg.cn/images/yxzj/img201606/heroimg/142/142-bigskin-1.jpg",
  "https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg",
];

function CrossfadeHeroArtwork() {
  const [layers, setLayers] = useState<[string, string]>([HERO_ARTWORK_SLIDES[0], HERO_ARTWORK_SLIDES[1]]);
  const [activeLayer, setActiveLayer] = useState(0);
  useEffect(() => {
    let nextSlide = 2;
    let activeSlot = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const nextUrl = HERO_ARTWORK_SLIDES[nextSlide % HERO_ARTWORK_SLIDES.length];
      const preload = new Image();
      preload.onload = () => {
        const nextSlot = 1 - activeSlot;
        setLayers((current) => { const updated: [string, string] = [...current]; updated[nextSlot] = nextUrl; return updated; });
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
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-[1] w-[58%] overflow-hidden opacity-70 [mask-image:linear-gradient(to_right,transparent,black_30%)] sm:w-[72%] sm:opacity-100 lg:w-[82%]">
      {layers.map((src, index) => (
        <img key={index} src={src} alt="" decoding="async" fetchPriority={index === 0 ? "high" : "auto"} loading={index === 0 ? "eager" : "lazy"} className={"hero-artwork-layer absolute inset-0 h-full w-full object-cover object-center " + (activeLayer === index ? "is-active" : "")} />
      ))}
      <div className="absolute inset-0 bg-gradient-to-l from-slate-950/10 via-slate-950/25 to-transparent" />
    </div>
  );
}
function Home() {
  const en = useUiLanguage() === "en";
  const [spotlightItems, setSpotlightItems] = useState<HomeGameSpotlightItem[]>([]);
  const [spotlightShown, setSpotlightShown] = useState<HomeGameSpotlightItem[]>([]);
  const [spotlightLoading, setSpotlightLoading] = useState(true);
  const [spotlightFallback, setSpotlightFallback] = useState(false);
  const [failedSpotlightImages, setFailedSpotlightImages] = useState<Set<string>>(() => new Set());
  const pickSpotlight = (items: HomeGameSpotlightItem[]) => {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setSpotlightShown(shuffled.slice(0, 4));
  };
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const items = await getHomeGameSpotlight(en ? "en" : "my");
        if (!active) return;
        setSpotlightItems(items);
        pickSpotlight(items);
      } catch {
        if (!active) return;
        setSpotlightItems([]);
        setSpotlightShown([]);
        setSpotlightFallback(true);
      } finally {
        if (active) setSpotlightLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [en]);
  useEffect(() => {
    if (spotlightLoading || spotlightItems.length < 2) return;
    const rotate = window.setInterval(() => {
      if (document.visibilityState === "visible") pickSpotlight(spotlightItems);
    }, 15000);
    return () => window.clearInterval(rotate);
  }, [spotlightLoading, spotlightItems]);
  const featureText: Record<string, { title: string; description: string; action: string }> = en ? {
    "/ideas": { title: "Content Ideas", description: "Create distinctive gameplay video ideas for your game.", action: "Generate ideas" },
    "/encyclopedia": { title: "Hero Encyclopedia", description: "Explore heroes and characters across different games.", action: "Find a hero" },
    "/captions": { title: "Captions & Hashtags", description: "Create engaging captions and relevant hashtags.", action: "Create captions" },
    "/editing": { title: "Editing Assistant", description: "Get advice on editing flow, hooks, and video storytelling.", action: "Get help" },
    "/tiktok-analyzer": { title: "TikTok Creator Hub", description: "Analyze your account, review analytics, and create growth strategies and plans in one place.", action: "Open TikTok tools" },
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
        <CrossfadeHeroArtwork />
        <div className="relative z-10 max-w-full sm:max-w-[62%]">
          <div className="esports-kicker mb-3">{en ? "GAMING CREATOR WORKSPACE" : "GAMING CREATOR WORKSPACE"}</div>
          <h1 className="mt-5 font-display text-3xl font-black leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
            PLAY HARD.<br /><span className="text-primary">CREATE</span> SMART.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
            {en ? "An AI command center for gameplay creators. Manage complete content packages, editing, and creator growth in one place." : "Gameplay Creator တွေအတွက် AI Command Center။ Idea၊ Script၊ Caption၊ Hashtag နဲ့ Platform အလိုက် Content များကို တစ်နေရာတည်းမှာ ဖန်တီးစီမံလိုက်ပါ။"}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link to="/ideas" search={{ game: "" }} className="esports-action"> <Zap className="h-4 w-4" /> {en ? "Start creating" : "စတင်ဖန်တီးမယ်"} <ArrowUpRight className="h-4 w-4" /></Link>
            <Link to="/encyclopedia" search={{ game: "", hero: "" }} className="esports-outline inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-foreground"><Gamepad2 className="h-4 w-4 text-primary" /> {en ? "Hero Database" : "Hero Database"}</Link>
          </div>
        </div>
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
          <div>
            <div className="esports-kicker">AI GAME SPOTLIGHT</div>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">{en ? "POPULAR GAMES & HEROES" : "လူကြိုက်များသော GAME နှင့် HERO များ"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{en ? "Heroes discovered and saved by your app, rotating automatically." : "App မှာ ရှာဖွေတွေ့ရှိပြီး မှတ်သားထားတဲ့ Hero တွေကို အလှည့်ကျ ပြသပေးပါတယ်။"}</p>
          </div>
          <button type="button" onClick={() => pickSpotlight(spotlightItems)} disabled={spotlightLoading || spotlightItems.length < 2} aria-label={en ? "Show another hero selection" : "Hero အတွဲအသစ် ပြရန်"} className="esports-outline inline-flex min-h-10 items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:text-primary disabled:opacity-50">
            <RefreshCw className="h-3.5 w-3.5 text-primary" /> {en ? "Show another mix" : "နောက်ထပ် အတွဲပြောင်းကြည့်မယ်"}
          </button>
        </div>
        {spotlightLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={en ? "Loading heroes" : "Hero များ ဖတ်နေသည်"}>{[0, 1, 2, 3].map((item) => <div key={item} className="esports-panel overflow-hidden p-0"><div className="h-40 animate-pulse bg-white/[.06]" /><div className="space-y-3 p-4"><div className="h-3 w-1/3 animate-pulse rounded bg-white/[.08]" /><div className="h-5 w-2/3 animate-pulse rounded bg-white/[.08]" /><div className="h-12 animate-pulse rounded-lg bg-white/[.05]" /></div></div>)}</div>
        ) : spotlightShown.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {spotlightShown.map((item) => (
              <article key={item.game + item.hero} className="esports-panel group flex min-h-[205px] flex-col overflow-hidden p-0">
                <div className="relative h-40 overflow-hidden bg-gradient-to-br from-slate-800 via-slate-900 to-emerald-950">
                  {item.imageUrl && !failedSpotlightImages.has(item.game + "::" + item.hero) ? (
                    <img src={item.imageUrl} alt={item.hero + " from " + item.game} loading="lazy" className="h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-[1.04]" onError={() => setFailedSpotlightImages((current) => new Set(current).add(item.game + "::" + item.hero))} />
                  ) : (
                    <div className="flex h-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_35%,rgba(74,222,128,.2),transparent_65%)]">
                      <span className="font-display text-5xl font-black tracking-widest text-white/15">{item.hero.slice(0, 1).toUpperCase()}</span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/10 to-transparent" />
                  <span className="absolute bottom-3 left-3 rounded-md border border-white/20 bg-slate-950/70 px-2 py-1 text-[10px] font-bold tracking-wide text-white backdrop-blur">{item.genre}</span>
                  <span className="absolute right-3 top-3 rounded-md border border-white/15 bg-slate-950/60 px-2 py-1 text-[10px] font-semibold text-white/90">{item.game}</span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{en ? "DISCOVERED IN APP" : "APP မှ ရှာဖွေတွေ့ရှိထားသည်"}</p>
                <h3 className="mt-1 text-sm font-bold leading-5 text-foreground">{item.game}</h3>
                <div className="mt-3 rounded-lg border border-border bg-white/[.025] p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{en ? "Featured hero" : "ဖော်ပြထားသော Hero"}</p>
                  <p className="mt-1 font-display text-base font-bold text-primary">{item.hero}</p>
                </div>
                <p className="mt-3 flex-1 text-xs leading-6 text-muted-foreground">{item.description}</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                  <Link to="/encyclopedia" search={{ game: item.game, hero: item.hero }} className="inline-flex items-center gap-2 text-xs font-bold text-primary">{en ? "Hero details" : "Hero အသေးစိတ်"}<ArrowUpRight className="h-3.5 w-3.5" /></Link>
                  <Link to="/ideas" search={{ game: item.game }} className="inline-flex items-center gap-2 text-xs font-bold text-foreground">{en ? "Create content" : "Content ဖန်တီးရန်"}<Zap className="h-3.5 w-3.5 text-primary" /></Link>
                </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="esports-panel p-6 text-center text-sm text-muted-foreground">
            {en ? "No discovered heroes yet. Search for a hero in Hero Encyclopedia to add it here." : "Hero များ မတွေ့ရှိရသေးပါ။ Hero Encyclopedia မှာ Hero တစ်ခုကို ရှာဖွေပြီး ဒီနေရာမှာ ထည့်သွင်းနိုင်ပါတယ်။"}
            <div className="mt-3"><Link to="/encyclopedia" search={{ game: "", hero: "" }} className="inline-flex items-center gap-2 text-xs font-bold text-primary">{en ? "Discover a hero" : "Hero ရှာဖွေရန်"}<ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
          </div>
        )}
        {spotlightFallback && <p className="text-[10px] text-muted-foreground">{en ? "Spotlight memory is temporarily unavailable." : "Spotlight မှတ်ဉာဏ်ကို ယာယီဖတ်မရပါ။"}</p>}
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
        <div className="esports-panel p-5 sm:p-6">
          <div className="esports-kicker">MISSION BRIEFING</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "Content Creation Workflow" : "Content ဖန်တီးမှု Workflow"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Build your creator workflow step by step." : "အဆင့်လိုက်လုပ်ဆောင်ပြီး ကိုယ့်ရဲ့ Creator Workflow ကို တည်ဆောက်ပါ။"}</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 01</span><Target className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Choose a topic" : "အကြောင်းအရာ ရွေးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Set your game and goal." : "ဂိမ်းနဲ့ ရည်ရွယ်ချက် သတ်မှတ်ပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 02</span><Zap className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Use AI assistance" : "AI အကူအညီယူပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Create ideas, scripts, captions, and hashtags in one workflow." : "Idea၊ Script၊ Caption နဲ့ Hashtag ကို တစ်နေရာတည်း ဖန်တီးပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 03</span><ShieldCheck className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Review and publish" : "စစ်ဆေးပြီး ထုတ်ဝေပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Review and save your results." : "ရလဒ်ကို ပြန်စစ်ပြီး သိမ်းဆည်းပါ။"}</p></li>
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
