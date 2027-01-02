import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowUpRight, AudioLines, BookOpen, Bookmark,
  Gamepad2, RefreshCw, Sparkles, WandSparkles, Zap,
} from "lucide-react";
import { seo, useUiLanguage } from "@/components/app/ui";
import { getHomeGameSpotlight, type HomeGameSpotlightItem } from "@/lib/services";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content ဖန်တီးရေး Dashboard"),
  component: Home,
});

const HERO_ARTWORK_SLIDES = [
  "https://raw.githubusercontent.com/Sparkies01/Splash/main/Nana/Mistbender%20Nana.png",
  "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crystal_maiden.png",
  "https://game.gtimg.cn/images/yxzj/img201606/heroimg/142/142-bigskin-1.jpg",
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
  { to: "/voiceover" as const, icon: AudioLines, number: "02", titleMy: "AI Voice-over Studio", titleEn: "AI Voice-over Studio", descMy: "မြန်မာနဲ့ English Script များကို AI အသံအဖြစ် ပြောင်းပါ။", descEn: "Write bilingual gaming scripts and turn them into AI narration.", iconTone: "linear-gradient(135deg,#ec4899,#a855f7)" },
  { to: "/encyclopedia" as const, icon: BookOpen, number: "03", titleMy: "Hero Encyclopedia", titleEn: "Hero Encyclopedia", descMy: "Game မျိုးစုံက Hero နဲ့ Character အချက်အလက်တွေကို ရှာဖွေပါ။", descEn: "Explore heroes, characters, and game knowledge.", iconTone: "linear-gradient(135deg,#38bdf8,#6366f1)" },
  { to: "/video-enhancer" as const, icon: WandSparkles, number: "04", titleMy: "Video Quality Enhancer", titleEn: "Video Quality Enhancer", descMy: "Video quality ကို မြှင့်တင်ပြီး export ထုတ်ပါ။", descEn: "Enhance video quality and export in high resolution.", iconTone: "linear-gradient(135deg,#14b8a6,#22c55e)" },
  { to: "/saved" as const, icon: Bookmark, number: "05", titleMy: "သိမ်းဆည်းထားသည်များ", titleEn: "Saved Results", descMy: "သိမ်းထားတဲ့ AI ရလဒ်တွေကို ပြန်ကြည့်ပါ။", descEn: "Return to the AI results you have saved.", iconTone: "linear-gradient(135deg,#fb7185,#f59e0b)" },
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

  const pickSpotlight = (items: HomeGameSpotlightItem[]) => {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = shuffled[i];
      if (tmp && shuffled[j]) { shuffled[i] = shuffled[j]; shuffled[j] = tmp; }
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
      if (document.visibilityState !== "visible") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest(".home-dashboard")) return;
      pickSpotlight(spotlightItems);
    }, 15000);
    return () => window.clearInterval(rotate);
  }, [spotlightLoading, spotlightItems]);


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
            <div className="esports-kicker">YOUR RECENT PROJECTS</div>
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
                      <div className="flex h-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_35%,rgba(74,222,128,.2),transparent_65%)]"><span className="font-display text-5xl font-black tracking-widest text-slate-900/15">{item.hero.slice(0, 1).toUpperCase()}</span></div>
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
