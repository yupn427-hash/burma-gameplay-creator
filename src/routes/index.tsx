import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { nav } from "@/components/app/nav";
import {
  ArrowUpRight, AudioLines, BookOpen, Bookmark, CheckCircle2,
  ChevronDown, Facebook, Gamepad2, Lightbulb, RefreshCw, ShieldCheck, Sparkles,
  Target, WandSparkles, Zap,
} from "lucide-react";
import { seo, useUiLanguage } from "@/components/app/ui";
import { getHomeGameSpotlight, type HomeGameSpotlightItem } from "@/lib/services";
import { AgentTaskCenter } from "@/components/agent-team/agent-task-center";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content ဖန်တီးရေး Dashboard"),
  component: Home,
});

const HERO_ARTWORK_SLIDES = [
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
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(2,6,23,.98)_0%,rgba(2,6,23,.88)_35%,rgba(2,6,23,.38)_72%,rgba(2,6,23,.2)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(2,6,23,.86),transparent_52%)]" />
      <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-primary/15 blur-3xl" />
    </div>
  );
}

const TOOL_CARDS = [
  { to: "/ideas" as const, icon: WandSparkles, number: "01", titleMy: "Gaming Creator Studio", titleEn: "Gaming Creator Studio", descMy: "Idea၊ Script၊ Caption နဲ့ Hashtag ကို Project တစ်ခုတည်းမှာ ဖန်တီးပါ။", descEn: "Turn one gaming topic into ideas, scripts, captions, and hashtags.", iconTone: "text-lime-300" },
  { to: "/voiceover" as const, icon: AudioLines, number: "02", titleMy: "AI Voice-over Studio", titleEn: "AI Voice-over Studio", descMy: "မြန်မာနဲ့ English Script များကို AI အသံအဖြစ် ပြောင်းပါ။", descEn: "Write bilingual gaming scripts and turn them into AI narration.", iconTone: "text-emerald-300" },
  { to: "/encyclopedia" as const, icon: BookOpen, number: "03", titleMy: "Hero Encyclopedia", titleEn: "Hero Encyclopedia", descMy: "Game မျိုးစုံက Hero နဲ့ Character အချက်အလက်တွေကို ရှာဖွေပါ။", descEn: "Explore heroes, characters, and game knowledge.", iconTone: "text-cyan-300" },
  { to: "/saved" as const, icon: Bookmark, number: "04", titleMy: "သိမ်းဆည်းထားသည်များ", titleEn: "Saved Results", descMy: "သိမ်းထားတဲ့ AI ရလဒ်တွေကို ပြန်ကြည့်ပါ။", descEn: "Return to the AI results you have saved.", iconTone: "text-rose-300" },
];


const SPOTLIGHT_SEED: HomeGameSpotlightItem[] = [
  { game: "Dota 2", genre: "Disabler · Initiator", hero: "Pudge", description: "Hook နဲ့ ပွဲကို ပြောင်းလဲနိုင်တဲ့ နာမည်ကျော် Hero။", imageUrl: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/pudge.png" },
  { game: "Dota 2", genre: "Carry · Escape", hero: "Anti-Mage", description: "Late game မှာ အလွန်အားကောင်းတဲ့ Carry Hero။", imageUrl: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/antimage.png" },
  { game: "Dota 2", genre: "Carry · Nuker", hero: "Invoker", description: "Spell ၁၀ မျိုးနဲ့ Skill အမြင့်ဆုံး Hero တစ်ယောက်။", imageUrl: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/invoker.png" },
  { game: "Dota 2", genre: "Carry · Pusher", hero: "Juggernaut", description: "Omnislash နဲ့ ရန်သူအဖွဲ့ကို ချေမှုန်းနိုင်တဲ့ Hero။", imageUrl: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/juggernaut.png" },
  { game: "Mobile Legends: Bang Bang", genre: "Marksman · Gold", hero: "Layla", description: "အဝေးပစ် Damage အမြင့်ဆုံး Marksman Hero။", imageUrl: "https://mlbbdex.com/visuels/heros/layla/portrait.webp" },
  { game: "Mobile Legends: Bang Bang", genre: "Assassin · Jungle", hero: "Gusion", description: "Dagger combo နဲ့ မြန်ဆန်တဲ့ Assassin Hero။", imageUrl: "https://mlbbdex.com/visuels/heros/gusion/portrait.webp" },
  { game: "Mobile Legends: Bang Bang", genre: "Assassin · Jungle", hero: "Fanny", description: "Cable နဲ့ ပျံသန်းတိုက်ခိုက်တဲ့ Skill Hero။", imageUrl: "https://mlbbdex.com/visuels/heros/fanny/portrait.webp" },
  { game: "Mobile Legends: Bang Bang", genre: "Marksman · Gold", hero: "Miya", description: "Invisible ဖြစ်ပြီး Damage ပေးနိုင်တဲ့ Marksman။", imageUrl: "https://mlbbdex.com/visuels/heros/miya/portrait.webp" },
  { game: "Honor of Kings", genre: "Mage · Mid Lane", hero: "Xiao Qiao", description: "Fan နဲ့ AoE Damage ပေးတဲ့ Mage Hero။", imageUrl: "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/3USAOjE5.jpg" },
  { game: "Honor of Kings", genre: "Fighter · Clash Lane", hero: "Arthur", description: "အစပြုသူတွေအတွက် သင့်တော်တဲ့ Fighter Hero။", imageUrl: "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/6CCHNHXG.jpg" },
  { game: "Honor of Kings", genre: "Mage · Mid Lane", hero: "Diaochan", description: "Dance combo နဲ့ လှပစွာ တိုက်ခိုက်တဲ့ Mage။", imageUrl: "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/0d0Nx5pH.jpg" },
  { game: "Honor of Kings", genre: "Assassin · Jungling", hero: "Li Bai", description: "Sword combo မြန်ဆန်တဲ့ Assassin Hero။", imageUrl: "https://camp.honorofkings.com/social/game/src/image_hero_cover_1275*718/9fQGYlvc.jpg" },
];

function Home() {
  const en = useUiLanguage() === "en";
  const [spotlightItems, setSpotlightItems] = useState<HomeGameSpotlightItem[]>(SPOTLIGHT_SEED);
  const [spotlightShown, setSpotlightShown] = useState<HomeGameSpotlightItem[]>([]);
  const [spotlightLoading, setSpotlightLoading] = useState(true);
  const [spotlightFallback, setSpotlightFallback] = useState(false);
  const [failedSpotlightImages, setFailedSpotlightImages] = useState<Set<string>>(() => new Set());
  const [routeUsage, setRouteUsage] = useState<Record<string, number>>({});

  const pickSpotlight = (items: HomeGameSpotlightItem[]) => {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setSpotlightShown(shuffled.slice(0, 4));
  };

  useEffect(() => { pickSpotlight(SPOTLIGHT_SEED); }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const discovered = (await getHomeGameSpotlight(en ? "en" : "my")).filter((item) => item.imageUrl);
        if (!active) return;
        const seen = new Set(discovered.map((item) => (item.game + "|" + item.hero).toLowerCase()));
        const items = [...discovered, ...SPOTLIGHT_SEED.filter((item) => !seen.has((item.game + "|" + item.hero).toLowerCase()))];
        setSpotlightItems(items);
        pickSpotlight(items);
      } catch {
        if (!active) return;
        setSpotlightItems(SPOTLIGHT_SEED);
        pickSpotlight(SPOTLIGHT_SEED);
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
    <div className="home-dashboard space-y-5 pb-6 sm:space-y-6">
      <section className="esports-hero home-hero relative isolate min-h-[330px] overflow-hidden rounded-3xl border border-white/10 p-5 shadow-2xl shadow-black/20 sm:min-h-[360px] sm:p-7 lg:p-8">
        <CrossfadeHeroArtwork />
        <div className="relative z-10 flex min-h-[290px] flex-col justify-between sm:min-h-[310px]">
          <div className="max-w-2xl">
            <div className="mb-5 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-bold tracking-[.12em] text-primary backdrop-blur sm:rounded-full sm:tracking-[.2em]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              MY GAMING AI AGENT <span className="text-white/40">/</span> CREATOR COMMAND CENTER
            </div>
            <h1 className="max-w-2xl font-display text-[2rem] font-black leading-[1.1] tracking-[-.04em] text-white sm:text-5xl lg:text-6xl sm:leading-[.98]">
              PLAY WITH<br /><span className="text-primary [text-shadow:0_0_34px_rgba(163,230,53,.2)]">PURPOSE.</span><br />CREATE WITH AI.
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-7 text-slate-200/85 sm:text-base">
              {en ? "Your all-in-one gaming creator workspace. Plan smarter, create faster, and turn gameplay into content worth sharing." : "Gaming Creator တစ်ယောက်အတွက် လိုအပ်တဲ့ AI Tools တွေကို တစ်နေရာတည်းမှာ အသုံးပြုပါ။ Idea ရှာဖွေခြင်းကနေ Content ဖန်တီးခြင်း၊ တိုးတက်မှုစီမံခြင်းအထိ ပိုမိုစနစ်ကျစွာ လုပ်ဆောင်လိုက်ပါ။"}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/ideas" search={{ game: "" }} className="esports-action group inline-flex w-full items-center justify-center gap-2 px-5 py-4 text-sm font-extrabold shadow-lg shadow-primary/15 sm:w-auto">
                <Sparkles className="h-4 w-4" /> {en ? "Create with AI" : "AI နဲ့ စတင်ဖန်တီးမယ်"} <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
          <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-white/15 pt-5 text-xs font-bold tracking-[.15em] text-slate-300 sm:mt-5">
            <span className="inline-flex items-center gap-2"><Zap className="h-4 w-4 text-primary" /> IDEAS & SCRIPTS</span>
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
            <div className="esports-kicker">AI GAME SPOTLIGHT</div>
            <h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">{en ? "Games & heroes to explore" : "စူးစမ်းလေ့လာရန် Game နှင့် Hero များ"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{en ? "Random heroes from Dota 2, MLBB and Honor of Kings — refreshed automatically." : "Dota 2၊ MLBB နဲ့ Honor of Kings က Hero များကို Random အလှည့်ကျ ပြသပေးပါတယ်။"}</p>
          </div>
          <button type="button" onClick={() => pickSpotlight(spotlightItems)} disabled={spotlightLoading || spotlightItems.length < 2} aria-label={en ? "Show another hero selection" : "Hero အတွဲအသစ် ပြရန်"} className="esports-outline inline-flex min-h-11 items-center gap-2 px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:text-primary disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw className="h-3.5 w-3.5 text-primary" /> {en ? "Refresh selection" : "အတွဲအသစ်ကြည့်မယ်"}
          </button>
        </div>
        {spotlightLoading && spotlightShown.length === 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={en ? "Loading heroes" : "Hero များ ဖတ်နေသည်"}>{[0, 1, 2, 3].map((item) => <div key={item} className="esports-panel overflow-hidden p-0"><div className="h-40 animate-pulse bg-white/[.06]" /><div className="space-y-3 p-4"><div className="h-3 w-1/3 animate-pulse rounded bg-white/[.08]" /><div className="h-5 w-2/3 animate-pulse rounded bg-white/[.08]" /><div className="h-12 animate-pulse rounded-lg bg-white/[.05]" /></div></div>)}</div>
        ) : spotlightShown.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {spotlightShown.map((item) => {
              const imageKey = item.game + "::" + item.hero;
              return (
                <article key={item.game + item.hero} className="esports-panel group flex min-h-[205px] flex-col overflow-hidden p-0 transition hover:border-primary/30">
                  <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-slate-800 via-slate-900 to-emerald-950">
                    {item.imageUrl && !failedSpotlightImages.has(imageKey) ? (
                      <>
                        <img src={item.imageUrl} alt="" aria-hidden="true" loading="lazy" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-xl" />
                        <img src={item.imageUrl} alt={item.hero + " from " + item.game} loading="lazy" className="relative h-full w-full object-contain object-center drop-shadow-[0_10px_24px_rgba(0,0,0,.55)] transition-transform duration-700 group-hover:scale-[1.04]" onError={() => setFailedSpotlightImages((current) => new Set(current).add(imageKey))} />
                      </>
                    ) : (
                      <div className="flex h-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_35%,rgba(74,222,128,.2),transparent_65%)]"><span className="font-display text-5xl font-black tracking-widest text-white/15">{item.hero.slice(0, 1).toUpperCase()}</span></div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/85 to-transparent" />
                    <span className="absolute bottom-3 left-3 rounded-md border border-white/20 bg-slate-950/70 px-2 py-1 text-xs font-bold tracking-wide text-white backdrop-blur">{item.genre}</span>
                    <span className="absolute right-3 top-3 rounded-md border border-white/15 bg-slate-950/60 px-2 py-1 text-xs font-semibold text-white/90">{item.game}</span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{en ? "FEATURED HERO" : "ဖော်ပြထားသော HERO"}</p>
                    <h3 className="mt-1 font-display text-base font-bold text-primary">{item.hero}</h3>
                    <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{item.description}</p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                      <Link to="/encyclopedia" search={{ game: item.game, hero: item.hero }} className="-mx-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-xs font-bold text-primary">{en ? "Hero details" : "Hero အသေးစိတ်"} <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                      <Link to="/ideas" search={{ game: item.game }} className="-mx-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-xs font-bold text-foreground">{en ? "Create content" : "Content ဖန်တီးရန်"} <Zap className="h-3.5 w-3.5 text-primary" /></Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="esports-panel p-6 text-center text-sm text-muted-foreground">
            {en ? "No discovered heroes yet. Search for a hero in Hero Encyclopedia to add it here." : "Hero များ မတွေ့ရှိရသေးပါ။ Hero Encyclopedia မှာ Hero တစ်ခုကို ရှာဖွေပြီး ဒီနေရာမှာ ထည့်သွင်းနိုင်ပါတယ်။"}
            <div className="mt-3"><Link to="/encyclopedia" search={{ game: "", hero: "" }} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-xs font-bold text-primary">{en ? "Discover a hero" : "Hero ရှာဖွေရန်"} <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
          </div>
        )}
        {spotlightFallback && !spotlightLoading && (
          <p role="status" className="text-xs text-muted-foreground">{en ? "Live hero discovery is unavailable right now, so featured heroes are shown instead." : "Hero အသစ်များ ယခုအချိန်တွင် မရနိုင်သေးသဖြင့် အထူးဖော်ပြထားသော Hero များကို ပြသထားပါသည်။"}</p>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Lightbulb className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Create" : "ဖန်တီးပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Ideas, scripts & captions" : "Idea၊ Script၊ Caption"}</p></div>
        </div>
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Target className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Improve" : "တိုးတက်အောင်လုပ်ပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Creator strategy & planning" : "Creator Strategy နဲ့ Planning"}</p></div>
        </div>
        <div className="esports-panel flex items-center gap-4 p-4 sm:p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300"><ShieldCheck className="h-5 w-5" /></div>
          <div><p className="text-sm font-bold">{en ? "Organize" : "စနစ်တကျစီမံပါ"}</p><p className="mt-0.5 text-xs text-muted-foreground">{en ? "Plan, save & review" : "Plan၊ Save၊ Review"}</p></div>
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
        <div className="home-tool-grid grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {TOOL_CARDS.map((tool) => (
            <Link key={tool.to} to={tool.to} {...(tool.to === "/ideas" ? { search: { game: "" } } : tool.to === "/encyclopedia" ? { search: { game: "", hero: "" } } : {})} className="home-tool-card group flex min-h-[112px] flex-col items-center justify-center rounded-2xl border border-border/80 bg-card/70 px-3 py-3 text-center transition duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[150px] sm:py-4">
              <span className={"grid h-12 w-12 place-items-center transition duration-200 group-hover:scale-110 sm:h-14 sm:w-14 " + tool.iconTone}>
                <tool.icon className="h-8 w-8 sm:h-9 sm:w-9" strokeWidth={1.8} />
              </span>
              <h3 className="mt-3 max-w-full text-xs font-bold leading-5 text-foreground sm:mt-4 sm:text-sm">{en ? tool.titleEn : tool.titleMy}</h3>
              <p className="mt-1 line-clamp-2 max-w-full text-xs leading-5 text-muted-foreground">{en ? tool.descEn : tool.descMy}</p>
            </Link>
          ))}
        </div>
      </section>

      <details open className="home-expandable esports-panel group overflow-hidden"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden"><span>{en ? "AI Agent Team · tasks and reports" : "AI Agent Team · Task နှင့် Report များ"}</span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-primary transition-transform group-open:rotate-180" /></summary><div className="border-t border-border/70 p-3 sm:p-4"><AgentTaskCenter /></div></details>
      <details className="home-expandable esports-panel group overflow-hidden"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden"><span>{en ? "Creator playbook & quick access" : "Creator လုပ်ငန်းစဉ်နှင့် Quick Access"}</span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-primary transition-transform group-open:rotate-180" /></summary><div className="border-t border-border/70 p-3 sm:p-4"><section className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <div className="esports-panel p-5 sm:p-6">
          <div className="esports-kicker">CREATOR PLAYBOOK</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "A simple workflow. Better content." : "အဆင့်လိုက်လုပ်ဆောင်ပြီး Content ပိုကောင်းအောင် ဖန်တီးပါ"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Move from an idea to a publish-ready plan." : "Idea တစ်ခုကနေ ထုတ်ဝေရန်အသင့် Content အထိ စနစ်တကျ လုပ်ဆောင်ပါ။"}</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            <li className="esports-step"><span className="font-display text-xs font-bold tracking-widest text-primary">STEP 01</span><Target className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Pick your angle" : "အကြောင်းအရာရွေးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Choose a game, hero, and audience." : "Game၊ Hero နဲ့ ပရိသတ်ကို သတ်မှတ်ပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-xs font-bold tracking-widest text-primary">STEP 02</span><Sparkles className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Build with AI" : "AI နဲ့ဖန်တီးပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Generate a hook, script, and caption." : "Hook၊ Script နဲ့ Caption ဖန်တီးပါ။"}</p></li>
            <li className="esports-step"><span className="font-display text-xs font-bold tracking-widest text-primary">STEP 03</span><CheckCircle2 className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">{en ? "Review & publish" : "စစ်ဆေးပြီး တင်ဆက်ပါ"}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{en ? "Polish your edit and plan the post." : "ပြန်လည်စစ်ဆေးပြီး တင်မည့်အချိန် စီစဉ်ပါ။"}</p></li>
          </ol>
        </div>
        <div className="esports-panel flex flex-col p-5 sm:p-6">
          <div className="esports-kicker">QUICK ACCESS</div>
          <h2 className="mt-2 text-lg font-bold">{en ? "Recently used workspaces" : "မကြာခဏ အသုံးပြုသောနေရာများ"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Your top tools on this browser." : "ဒီ Browser မှာ အသုံးများတဲ့ Tools များ။"}</p>
          <div className="mt-5 grid flex-1 grid-cols-2 gap-2">
            {quickAccessItems.length > 0 ? quickAccessItems.map((item) => (
              <Link key={item.to} to={item.to} className="esports-outline flex min-h-11 min-w-0 items-center gap-2 p-3 text-xs font-semibold text-foreground">
                <item.icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{en ? ({
                  "/ideas": "Creator Studio", "/encyclopedia": "Hero Encyclopedia",
                  "/saved": "Saved Results", "/settings": "Settings",
                } as Record<string, string>)[item.to] ?? item.label : item.label}</span>
                <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-bold tabular-nums text-primary">{item.visits}</span>
              </Link>
            )) : (
              <p className="col-span-2 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs leading-5 text-muted-foreground">{en ? "Your frequently used tools will appear here after you visit them." : "Tool တွေကို ဝင်ရောက်အသုံးပြုပြီးနောက် ဒီနေရာမှာ အလိုအလျောက် ပေါ်လာပါမယ်။"}</p>
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">{en ? "Based on visits saved in this browser." : "ဒီ Browser ထဲမှာ သိမ်းထားတဲ့ အသုံးပြုမှုအကြိမ်ရေအပေါ် အခြေခံထားသည်။"}</p>
        </div>
      </section></div></details>
      <details className="home-expandable esports-panel group overflow-hidden"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground [&::-webkit-details-marker]:hidden"><span>{en ? "Community & updates" : "Community နှင့် Update များ"}</span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-primary transition-transform group-open:rotate-180" /></summary><div className="border-t border-border/70 p-3 sm:p-4"><section className="esports-panel flex flex-col gap-4 overflow-hidden p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Gamepad2 className="h-5 w-5" /></div>
          <div><div className="esports-kicker">STAY CONNECTED</div><h2 className="mt-1 font-bold">{en ? "Keep building with the community" : "Creator Community နဲ့ ဆက်သွယ်ထားပါ"}</h2><p className="mt-1 text-xs text-muted-foreground">{en ? "Share feedback and follow creator updates." : "အကြံပြုချက်ပေးပို့ခြင်းနဲ့ Creator update များကို လိုက်လံကြည့်ရှုနိုင်ပါတယ်။"}</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-bold"><Facebook className="h-4 w-4 text-primary" />Facebook</a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-xs font-bold"><span className="font-bold" aria-hidden="true">♪</span>TikTok</a>
        </div>
      </section></div></details>
    </div>
  );
}
