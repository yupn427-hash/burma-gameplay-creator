import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, ExternalLink, Play, RefreshCw, Search, Sparkles, WandSparkles, X } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export const Route = createFileRoute("/tiktok-discovery")({
  head: () => ({
    meta: [
      { title: "MOBA Video Discovery" },
      { name: "description", content: "Discover, rank, and organize public MOBA gameplay videos." },
    ],
  }),
  component: Page,
});

type Game = "mlbb" | "hok" | "aov" | "wildrift" | "pokemonunite" | "lol" | "dota2";
type Category = "highlight" | "ranked" | "comeback" | "guide" | "teamfight";
type DiscoveryVideo = {
  id: string;
  game: Game;
  gameLabel: string;
  title: string;
  creator: string;
  description: string;
  thumbnail: string;
  sourceUrl: string;
  category: Category;
  categoryLabel: string;
  confidence: number;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  viralScore: number;
  duration: string;
};
type DiscoveryResponse = {
  videos: DiscoveryVideo[];
  configured?: boolean;
  cached?: boolean;
  fetchedAt?: string;
  message?: string;
};

function Page() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [game, setGame] = useState("all");
  const [heroInput, setHeroInput] = useState("");
  const [activeHero, setActiveHero] = useState("");
  const [category, setCategory] = useState("all");
  const [sortBy, setSortBy] = useState<"viral" | "views" | "newest">("viral");
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [videos, setVideos] = useState<DiscoveryVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(true);
  const [cached, setCached] = useState(false);
  const discoveryController = useRef<AbortController | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    discoveryController.current?.abort();
    discoveryController.current = controller;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ game });
        if (activeHero) params.set("hero", activeHero);
        const response = await fetch(`/api/video-discovery?${params.toString()}`, { headers: { Accept: "application/json" }, signal: controller.signal });
        const data = await response.json() as DiscoveryResponse;
        if (!response.ok) throw new Error(data.message || "Video Discovery မအောင်မြင်ပါ။");
        if (!cancelled) {
          setVideos(Array.isArray(data.videos) ? data.videos : []);
          setConfigured(data.configured !== false);
          setCached(data.cached === true);
          if (data.message) setError(data.message);
        }
      } catch (cause) {
        if (!cancelled && !(cause instanceof Error && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Video Discovery မအောင်မြင်ပါ။");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; controller.abort(); if (discoveryController.current === controller) discoveryController.current = null; };
  }, [game, activeHero]);

  const visibleVideos = useMemo(() => {
    const filtered = videos.filter(video => category === "all" || video.category === category);
    return [...filtered].sort((a, b) => {
      if (sortBy === "views") return b.views - a.views;
      if (sortBy === "newest") return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      return b.viralScore - a.viralScore;
    });
  }, [videos, category, sortBy]);
  useEffect(() => { setActiveIndex(0); }, [game, category, activeHero]);
  useEffect(() => {
    if (paused || visibleVideos.length < 2) return;
    const timer = window.setInterval(() => setActiveIndex(index => (index + 1) % visibleVideos.length), 30000);
    return () => window.clearInterval(timer);
  }, [paused, visibleVideos.length]);

  const current = visibleVideos[activeIndex];
  const heroSuggestions: Record<string, string[]> = {
    mlbb: ["Fanny", "Ling", "Chou", "Lancelot", "Joy"],
    hok: ["Alessio", "Marco", "Angela", "Dolia", "Lam"],
    aov: ["Nakroth", "Hayate", "Tulen", "Violet", "Aoi"],
    wildrift: ["Yasuo", "Ahri", "Jinx", "Lee Sin", "Lux"],
    lol: ["Yasuo", "Ahri", "Jinx", "Lee Sin", "Lux"],
    pokemonunite: ["Pikachu", "Mew", "Zoroark", "Greninja", "Miraidon"],
    dota2: ["Invoker", "Pudge", "Phantom Assassin", "Juggernaut", "Shadow Fiend"],
  };
  const suggestions = heroSuggestions[game] ?? ["Fanny", "Alessio", "Yasuo", "Invoker"];
  const move = (step: number) => setActiveIndex(index => (index + step + visibleVideos.length) % visibleVideos.length);
  const toggleSave = (video: DiscoveryVideo) => {
    const next = saved.includes(video.id) ? saved.filter(id => id !== video.id) : [...saved, video.id];
    setSaved(next);
    try { localStorage.setItem("bgc:demo-video-saved:v1", JSON.stringify(next)); } catch { /* optional storage */ }
  };
  const compactNumber = (value: number) => Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  const refreshVideos = async () => {
    discoveryController.current?.abort();
    const controller = new AbortController();
    discoveryController.current = controller;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ game });
      if (activeHero) params.set("hero", activeHero);
      const response = await fetch("/api/video-discovery?" + params.toString(), { cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal });
      const data = await response.json() as DiscoveryResponse;
      if (!response.ok) throw new Error(data.message || "Video Discovery မအောင်မြင်ပါ။");
      setVideos(Array.isArray(data.videos) ? data.videos : []);
      setConfigured(data.configured !== false);
      setCached(data.cached === true);
      if (data.message) setError(data.message);
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Video Discovery မအောင်မြင်ပါ။");
    } finally {
      if (discoveryController.current === controller) { discoveryController.current = null; setLoading(false); }
    }
  };

  const cancelDiscovery = () => { discoveryController.current?.abort(); discoveryController.current = null; setLoading(false); };

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/15 via-card to-background p-4 sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><Sparkles className="h-3.5 w-3.5" /> MOBA CREATOR HUB</div>
          <PageHeader title={en ? "Hero Discovery" : "MOBA Hero Discovery"} desc={en ? "Find gameplay inspiration for your favorite heroes. Explore highlights, guides and competitive matches." : "ကိုယ်ကြိုက်တဲ့ MOBA Hero တွေရဲ့ Gameplay Video၊ Highlight နဲ့ Guide တွေကို တစ်နေရာတည်းမှာ ရှာဖွေပါ။"} />
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full border border-border bg-background/70 px-3 py-1.5 text-muted-foreground">{en ? "7 MOBA games" : "MOBA ဂိမ်း ၇ မျိုး"}</span>
            <span className="rounded-full border border-border bg-background/70 px-3 py-1.5 text-muted-foreground">{en ? "YouTube videos" : "YouTube Video များ"}</span>
            <span className="rounded-full border border-border bg-background/70 px-3 py-1.5 text-muted-foreground">{en ? "Smart ranking" : "Smart Ranking"}</span>
          </div>
        </div>
      </div>
      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-primary"><span className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10"><Sparkles className="h-4 w-4" /></span><span>{en ? "DISCOVER GAMEPLAY" : "GAMEPLAY ရှာဖွေမှု"}<span className="mt-0.5 block text-[10px] font-normal text-muted-foreground">{en ? "Choose a game, then search a hero" : "ဂိမ်းရွေးပြီး Hero နာမည်နဲ့ ရှာပါ"}</span></span></div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">{paused ? (en ? "AUTO ROTATE PAUSED" : "အလိုအလျောက်ပြောင်းမှု ရပ်ထားသည်") : (en ? "AUTO ROTATE · 30 SEC" : "စက္ကန့် ၃၀ တိုင်း အလှည့်ကျ")}</span>
            <button type="button" className="btn btn-secondary px-3 py-1.5 text-xs" onClick={() => void refreshVideos()} disabled={loading}><RefreshCw className="h-3.5 w-3.5" />{en ? "Reload" : "ပြန်တင်ရန်"}</button>
            {loading && <button type="button" className="btn btn-ghost px-3 py-1.5 text-xs" onClick={cancelDiscovery}>{en ? "Cancel" : "ရပ်တန့်ရန်"}</button>}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs font-medium">{en ? "Game" : "ဂိမ်း"}
            <select className="field" value={game} onChange={event => setGame(event.target.value)}>
              <option value="all">{en ? "All games" : "ဂိမ်းအားလုံး"}</option>
              <optgroup label={en ? "Mobile MOBA" : "မိုဘိုင်း MOBA"}>
                <option value="mlbb">Mobile Legends: Bang Bang</option>
                <option value="hok">Honor of Kings</option>
                <option value="aov">Arena of Valor (RoV)</option>
                <option value="wildrift">League of Legends: Wild Rift</option>
                <option value="pokemonunite">Pokémon UNITE</option>
              </optgroup>
              <optgroup label={en ? "PC MOBA" : "PC MOBA"}>
                <option value="lol">League of Legends (PC)</option>
                <option value="dota2">Dota 2</option>
              </optgroup>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">{en ? "Video type" : "Video အမျိုးအစား"}
            <select className="field" value={category} onChange={event => setCategory(event.target.value)}>
              <option value="all">{en ? "All types" : "အမျိုးအစားအားလုံး"}</option>
              <option value="highlight">Highlight / Montage</option>
              <option value="ranked">Ranked / Full Match</option>
              <option value="comeback">Comeback / Clutch</option>
              <option value="guide">Hero Guide / Build</option>
              <option value="teamfight">Team Fight / Esports</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium">{en ? "Sort results" : "စီစဉ်ပုံ"}
            <select className="field" value={sortBy} onChange={event => setSortBy(event.target.value as "viral" | "views" | "newest")}>
              <option value="viral">{en ? "Smart score" : "Smart Viral Score"}</option>
              <option value="views">{en ? "Most views" : "View အများဆုံး"}</option>
              <option value="newest">{en ? "Newest first" : "အသစ်ဆုံး"}</option>
            </select>
          </label>
        </div>
        <form
          className="grid gap-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[.07] to-background p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
          onSubmit={event => { event.preventDefault(); setActiveHero(heroInput.trim().replace(/\s+/g, " ").slice(0, 50)); }}
        >
          <label className="min-w-0 space-y-1.5 text-xs font-medium" htmlFor="moba-hero-search">
            <span className="flex items-center gap-2"><Search className="h-3.5 w-3.5 text-primary" />{en ? "Search by hero" : "Hero အလိုက် ရှာရန်"}</span>
            <input
              id="moba-hero-search"
              className="field w-full min-w-0"
              type="search"
              maxLength={50}
              value={heroInput}
              onChange={event => setHeroInput(event.target.value)}
              placeholder={en ? "e.g. Fanny, Ling, Chou…" : "ဥပမာ - Fanny, Ling, Chou…"}
              autoComplete="off"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary flex-1 justify-center sm:flex-none" disabled={loading || !heroInput.trim()}><Search className="h-4 w-4" />{en ? "Search hero" : "ရှာရန်"}</button>
            {(heroInput || activeHero) && <button type="button" className="btn btn-secondary justify-center" aria-label={en ? "Clear hero search" : "Hero ရှာဖွေမှု ရှင်းရန်"} onClick={() => { setHeroInput(""); setActiveHero(""); }}><X className="h-4 w-4" />{en ? "Clear" : "ရှင်းရန်"}</button>}
          </div>
          <p className="text-[11px] leading-5 text-muted-foreground sm:col-span-2">
            {activeHero ? (en ? <>Searching YouTube for <strong>{activeHero}</strong> in {game === "all" ? "all games" : "the selected game"}. Results depend on video titles and descriptions.</> : <>YouTube မှ <strong>{activeHero}</strong> နဲ့ သက်ဆိုင်တဲ့ Video တွေကို {game === "all" ? "ဂိမ်းအားလုံး" : "ရွေးထားတဲ့ဂိမ်း"} အတွက် ရှာနေပါတယ်။ ရလဒ်က Video ခေါင်းစဉ်နဲ့ ဖော်ပြချက်ပေါ် မူတည်ပါတယ်။</>) : (en ? "Choose a game first for more accurate hero results. Search uses YouTube video titles and descriptions." : "Hero ရလဒ် ပိုတိကျဖို့ အရင်ဆုံး ဂိမ်းတစ်ခု ရွေးပါ။ Video ခေါင်းစဉ်နဲ့ ဖော်ပြချက်ကို အခြေခံရှာဖွေပါတယ်။")}
          </p>
          <div className="sm:col-span-2">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{en ? "QUICK PICKS" : "လူသုံးများတဲ့ Hero များ"}</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map(name => <button key={name} type="button" onClick={() => { setHeroInput(name); setActiveHero(name); }} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${activeHero.toLowerCase() === name.toLowerCase() ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background/70 text-foreground hover:border-primary/50 hover:bg-primary/5"}`}>{name}</button>)}
            </div>
          </div>
        </form>
        <p className="text-[11px] text-muted-foreground">
          {loading ? (en ? "Searching public videos…" : "Public Video များကို ရှာဖွေနေပါတယ်…") : cached ? (en ? "Showing cached results (refreshed every 6 hours)." : "သိမ်းဆည်းထားတဲ့ ရလဒ်ကို ပြသနေပါတယ် (၆ နာရီတစ်ကြိမ် အသစ်ရှာဖွေပါမယ်)။") : (en ? "Results are discovered from YouTube Data API." : "YouTube Data API မှတစ်ဆင့် Video အသစ်များကို ရှာဖွေထားပါတယ်။")}
        </p>
      </section>

      {loading ? (
        <div className="panel flex min-h-56 items-center justify-center gap-3 text-sm text-muted-foreground"><RefreshCw className="h-4 w-4 animate-spin" />{en ? "Discovering videos…" : "Video များ ရှာဖွေနေပါတယ်…"}</div>
      ) : !configured ? (
        <div className="panel space-y-3 py-8 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-primary" />
          <h2 className="text-base font-bold">{en ? "Live discovery is not configured yet" : "Live Video Discovery ကို မဖွင့်ရသေးပါ"}</h2>
          <p className="mx-auto max-w-xl text-sm leading-6 text-muted-foreground">{error || (en ? "Add a YouTube Data API key as a Cloudflare Worker secret named YOUTUBE_API_KEY. Never add it to frontend code." : "Cloudflare Worker ရဲ့ Secret ထဲမှာ YOUTUBE_API_KEY အမည်နဲ့ YouTube Data API Key ထည့်ပေးရပါမယ်။ API Key ကို Frontend Code ထဲမှာ မထည့်ပါနဲ့။")}</p>
          <a className="btn btn-secondary inline-flex" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">{en ? "Open YouTube API setup" : "YouTube API Setup ဖွင့်ရန်"} <ExternalLink className="h-3.5 w-3.5" /></a>
        </div>
      ) : error ? (
        <div className="panel py-8 text-center text-sm text-muted-foreground">{error}</div>
      ) : current ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2 px-1">
            <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">{en ? "DISCOVERED FOR YOU" : "ရှာဖွေတွေ့ရှိထားသော Video များ"}</p><h2 className="mt-1 text-lg font-bold">{activeHero || (en ? "Trending gameplay" : "လူကြည့်များတဲ့ Gameplay")}</h2></div>
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">{visibleVideos.length} {en ? "videos" : "ခု"}</span>
          </div>
        <article className="panel min-w-0 space-y-4 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{current.gameLabel}</p>
              <h2 className="mt-1 break-words text-lg font-bold">{current.title}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{en ? "Channel" : "Channel"}: {current.creator}</p>
            </div>
            <button type="button" className={`btn ${saved.includes(current.id) ? "btn-primary" : "btn-secondary"} shrink-0`} onClick={() => toggleSave(current)}>
              {saved.includes(current.id) ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              {saved.includes(current.id) ? (en ? "Saved" : "သိမ်းပြီး") : (en ? "Save" : "သိမ်းရန်")}
            </button>
          </div>
          <div
            className="aspect-video overflow-hidden rounded-xl bg-black"
            onMouseEnter={() => setPaused(true)}
            onTouchStart={() => setPaused(true)}
            onFocusCapture={() => setPaused(true)}
          >
            <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${current.id}`} title={current.title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="rounded-full bg-secondary px-2.5 py-1 font-semibold text-secondary-foreground">{current.categoryLabel}</span>
            <a className="inline-flex items-center gap-1 text-primary hover:underline" href={current.sourceUrl} target="_blank" rel="noreferrer">{en ? "Original video" : "မူရင်း Video"} <ExternalLink className="h-3 w-3" /></a>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{compactNumber(current.views)} {en ? "views" : "ကြည့်ရှုမှု"}</span>
            <span>{compactNumber(current.likes)} {en ? "likes" : "Like"}</span>
            <span>{compactNumber(current.comments)} {en ? "comments" : "မှတ်ချက်"}</span>
            <span className="font-semibold text-primary">{en ? "Smart score" : "Smart Score"}: {current.viralScore.toFixed(1)}/100</span>
            {current.duration && <span>{current.duration}</span>}
            {current.publishedAt && <span>{new Date(current.publishedAt).toLocaleDateString(language === "my" ? "my-MM" : "en-US")}</span>}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{current.description}</p>
          <div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[.04] p-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-primary"><WandSparkles className="h-4 w-4" />{en ? "AI-assisted format classification" : "Video အမျိုးအစား အလိုအလျောက်ခွဲခြားမှု"}</h3>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{en ? "Metadata match confidence" : "ခေါင်းစဉ်/ဖော်ပြချက် ကိုက်ညီမှု"}</span>
              <strong>{Math.round(current.confidence * 100)}%</strong>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(current.confidence * 100)}%` }} /></div>
            <p className="text-[11px] leading-5 text-muted-foreground">{en ? "Classification is based on public video titles and descriptions. It is a metadata classifier, not a frame-by-frame AI review." : "ဒီခွဲခြားမှုဟာ Public Video ခေါင်းစဉ်နဲ့ Description ကို အခြေခံထားတာပါ။ Video Frame တစ်ခုချင်းကို AI နဲ့ ကြည့်ရှုစစ်ဆေးထားတာ မဟုတ်သေးပါ။"}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-xs tabular-nums text-muted-foreground">{activeIndex + 1} / {visibleVideos.length}</span>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" type="button" onClick={() => setPaused(value => !value)}>{paused ? (en ? "Resume auto-rotate" : "အလိုအလျောက်ပြောင်းမှု ပြန်စရန်") : (en ? "Pause auto-rotate" : "အလိုအလျောက်ပြောင်းမှု ရပ်ရန်")}</button>
              <button className="btn btn-secondary" type="button" onClick={() => move(-1)}>{en ? "Previous" : "နောက်ပြန်"}</button>
              <button className="btn btn-primary" type="button" onClick={() => move(1)}>{en ? "Next video" : "နောက် Video"} <Play className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </article>
        {visibleVideos.length > 1 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visibleVideos.map((video, index) => <button key={video.id} type="button" onClick={() => { setActiveIndex(index); setPaused(true); }} className={`group min-w-0 overflow-hidden rounded-xl border text-left transition-all ${index === activeIndex ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40"}`}>
            <div className="relative aspect-video overflow-hidden bg-muted">
              {video.thumbnail ? <img src={video.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" /> : <div className="grid h-full place-items-center text-muted-foreground"><Play className="h-7 w-7" /></div>}
              <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">{video.duration || "Video"}</span>
              {index === activeIndex && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-1 text-[9px] font-bold text-primary-foreground">{en ? "PLAYING" : "ဖွင့်ထားသည်"}</span>}
            </div>
            <div className="space-y-1 p-2.5"><p className="line-clamp-2 text-xs font-semibold leading-5">{video.title}</p><p className="truncate text-[10px] text-muted-foreground">{video.creator}</p><p className="text-[10px] font-semibold text-primary">{compactNumber(video.views)} {en ? "views" : "ကြည့်ရှုမှု"} · {video.viralScore.toFixed(0)} pts</p></div>
          </button>)}
        </div>}
        </section>
      ) : (
        <div className="panel py-10 text-center text-sm text-muted-foreground">{en ? "No high-confidence videos match this filter yet. Try another game or category." : "ဒီ Filter နဲ့ ကိုက်ညီတဲ့ ယုံကြည်စိတ်ချရတဲ့ Video မတွေ့သေးပါ။ ဂိမ်း သို့မဟုတ် အမျိုးအစား ပြောင်းကြည့်ပါ။"}</div>
      )}
      <div className="rounded-xl border border-sky-400/20 bg-sky-400/[.06] p-3 text-xs leading-5 text-muted-foreground">
        <div className="mb-1 flex items-center gap-2 font-bold text-sky-300"><Sparkles className="h-4 w-4" />{en ? "Discovery notes" : "ရှာဖွေမှုအကြောင်း"}</div>
        {en ? "Videos are discovered from public, embeddable YouTube results and cached for up to 6 hours. Smart Score is an estimate based on public views, likes, comments and upload freshness; it is not an official YouTube ranking." : "Public ဖြစ်ပြီး Embed လုပ်ခွင့်ရှိတဲ့ YouTube Video များကို ရှာဖွေပြီး ၆ နာရီအထိ Cache သိမ်းထားပါတယ်။ Smart Score ကို View၊ Like၊ Comment နဲ့ တင်ထားတဲ့အချိန်အပေါ် ခန့်မှန်းတွက်ချက်ထားတာဖြစ်ပြီး YouTube ရဲ့ တရားဝင် Ranking မဟုတ်ပါ။"}
      </div>
    </div>
  );
}
