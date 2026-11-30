import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { Menu, X, Gamepad2, Radio, ChevronRight, Sparkles, Trophy, Circle, CheckCircle2 } from "lucide-react";
import { nav } from "./nav";
import { applySavedGlobalBackground } from "./GlobalBackgroundSettings";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [missionDay, setMissionDay] = useState("");
  const [completedMissions, setCompletedMissions] = useState<string[]>([]);
  const [creatorXp, setCreatorXp] = useState(0);
  const dailyMissions = [
    { id: "ideas", to: "/ideas", xp: 100, en: "Create a content idea", my: "Content Idea တစ်ခု ဖန်တီးမယ်" },
    { id: "hero", to: "/encyclopedia", xp: 50, en: "Explore a hero", my: "Hero တစ်ယောက် လေ့လာမယ်" },
    { id: "editing", to: "/editing", xp: 75, en: "Plan a video edit", my: "Video Editing Plan တစ်ခု ဆွဲမယ်" },
  ];
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
        ;
      if (focusable.length === 0) {
        event.preventDefault();
        drawerRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !drawerRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !drawerRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const scrollY = window.scrollY;
    const body = document.body;
    const root = document.documentElement;
    const previousBodyStyles = {
      position: body.style.position, top: body.style.top, left: body.style.left,
      right: body.style.right, width: body.style.width, overflow: body.style.overflow,
    };
    const previousRootOverflow = root.style.overflow;
    body.style.position = "fixed";
    body.style.top = "-" + scrollY + "px";
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    root.style.overflow = "hidden";

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      body.style.position = previousBodyStyles.position;
      body.style.top = previousBodyStyles.top;
      body.style.left = previousBodyStyles.left;
      body.style.right = previousBodyStyles.right;
      body.style.width = previousBodyStyles.width;
      body.style.overflow = previousBodyStyles.overflow;
      root.style.overflow = previousRootOverflow;
      window.scrollTo(0, scrollY);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
      else menuButtonRef.current?.focus();
    };
  }, [open]);

  useEffect(() => {
    const today = new Date().toLocaleDateString("en-CA");
    setMissionDay(today);
    try {
      const saved = JSON.parse(localStorage.getItem("bgc:creator-missions:v1") ?? "{}") as { day?: string; completed?: string[]; xp?: number };
      setCompletedMissions(saved.day === today && Array.isArray(saved.completed) ? saved.completed : []);
      setCreatorXp(Math.max(0, Number(saved.xp) || 0));
    } catch {
      setCompletedMissions([]);
      setCreatorXp(0);
    }
  }, []);

  useEffect(() => {
    if (!missionDay) return;
    try {
      localStorage.setItem("bgc:creator-missions:v1", JSON.stringify({ day: missionDay, completed: completedMissions, xp: creatorXp }));
    } catch {
      // Keep the sidebar usable when browser storage is unavailable.
    }
  }, [missionDay, completedMissions, creatorXp]);

  const toggleMission = (id: string, xp: number) => {
    setCompletedMissions((current) => {
      const isDone = current.includes(id);
      setCreatorXp((total) => Math.max(0, total + (isDone ? -xp : xp)));
      return isDone ? current.filter((item) => item !== id) : [...current, id];
    });
  };

  useEffect(() => {
    const syncLanguage = () => setLanguage(getCreatorPreferences().language);
    syncLanguage();
    void applySavedGlobalBackground();
    window.addEventListener("bgc-language-change", syncLanguage);
    window.addEventListener("bgc:preferences-updated", syncLanguage);
    return () => {
      window.removeEventListener("bgc-language-change", syncLanguage);
      window.removeEventListener("bgc:preferences-updated", syncLanguage);
    };
  }, []);

  const labels: Record<string, string> = language === "en" ? {
    "/": "Dashboard", "/ideas": "Content Studio", "/encyclopedia": "Hero Encyclopedia",
    "/editing": "Editing Assistant", "/tiktok-analyzer": "TikTok Creator Hub",
    "/tiktok-discovery": "TikTok MOBA Discovery", "/planner": "Content Planner",
    "/settings": "Settings", "/ai-usage": "AI Usage & Limits", "/about": "About",
    "/contact": "Contact Us · AI Help", "/growth": "Creator Growth",
    "/captions": "Captions & Hashtags", "/saved": "Saved Results", "/account": "Account",
  } : {};

  const path = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (to: string) => to === "/" ? path === "/" : path === to || path.startsWith(to + "/");

  useEffect(() => {
    if (path === "/" || path === "/about") return;
    try {
      const key = "bgc:route-usage:v1";
      const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number>;
      const visits = { ...stored, [path]: Math.max(0, Number(stored[path]) || 0) + 1 };
      localStorage.setItem(key, JSON.stringify(visits));
      window.dispatchEvent(new Event("bgc:route-usage-updated"));
    } catch {
      // Keep navigation working if browser storage is unavailable.
    }
  }, [path]);

  const side = (
    <nav aria-label={language === "en" ? "Main navigation" : "အဓိက လမ်းညွှန်မီနူး"} className="flex flex-col gap-1.5 px-3 pb-5">
      <p className="px-3 pb-2 pt-3 font-display text-[10px] font-bold uppercase tracking-[.22em] text-muted-foreground">{language === "en" ? "Command Center" : "ထိန်းချုပ်ရေး မီနူး"}</p>
      {nav.map((n) => {
        const active = isActive(n.to);
        return (
          <Link key={n.to} to={n.to} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
            className={"app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-[13px] transition-all duration-200 " + (active ? "app-nav-link-active text-primary font-bold" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")}>
            <n.icon aria-hidden="true" className={"h-[17px] w-[17px] shrink-0 " + (active ? "text-primary" : "text-muted-foreground")} />
            <span className="flex-1">{labels[n.to] ?? n.label}</span>
            {active && <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-primary" />}
          </Link>
        );
      })}
      <div className="mx-1 mt-5 rounded-xl border border-primary/15 bg-primary/[.045] p-3">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><Radio className="h-3 w-3" aria-hidden="true" /> {language === "en" ? "Creator Station" : "Creator နေရာ"}</div>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{language === "en" ? "Manage your gaming content workflow in one place." : "Gaming content ဖန်တီးမှုကို တစ်နေရာတည်းမှာ စီမံပါ။"}</p>
      </div>
    </nav>
  );

  const creatorLevel = Math.floor(creatorXp / 1000) + 1;
  const levelProgress = creatorXp % 1000;
  const brand = (
    <section aria-label={language === "en" ? "Creator missions and progress" : "Creator Mission နှင့် တိုးတက်မှု"} className="mx-3 my-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[.10] via-sidebar to-emerald-500/[.05] p-3 shadow-[0_8px_28px_rgba(0,0,0,.16)]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.17em] text-primary">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {language === "en" ? "Daily Creator Missions" : "နေ့စဉ် Creator Mission"}
        </div>
        <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">{completedMissions.length}/{dailyMissions.length}</span>
      </div>
      <div className="space-y-1.5">
        {dailyMissions.map((mission) => {
          const done = completedMissions.includes(mission.id);
          return (
            <div key={mission.id} className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-white/[.035]">
              <button type="button" onClick={() => toggleMission(mission.id, mission.xp)} aria-label={(done ? (language === "en" ? "Mark incomplete: " : "မပြီးသေးကြောင်း ပြရန်: ") : (language === "en" ? "Mark complete: " : "ပြီးမြောက်ကြောင်း မှတ်ရန်: ")) + (language === "en" ? mission.en : mission.my)} aria-pressed={done} className="shrink-0 rounded-full text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {done ? <CheckCircle2 className="h-[17px] w-[17px]" /> : <Circle className="h-[17px] w-[17px] text-muted-foreground" />}
              </button>
              <Link to={mission.to} onClick={() => setOpen(false)} className={"min-w-0 flex-1 truncate text-[11px] font-medium transition-colors hover:text-primary " + (done ? "text-muted-foreground line-through" : "text-sidebar-foreground/90")}>
                {language === "en" ? mission.en : mission.my}
              </Link>
              <span className="shrink-0 text-[10px] font-bold tabular-nums text-primary">+{mission.xp} XP</span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 border-t border-primary/15 pt-3">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-muted-foreground">
            <Trophy className="h-3 w-3 text-primary" aria-hidden="true" />
            {language === "en" ? "Creator Level" : "Creator Level"}
          </div>
          <span className="font-display text-xs font-extrabold text-primary">LV. {creatorLevel}</span>
        </div>
        <div role="progressbar" aria-label={language === "en" ? "Progress to next creator level" : "နောက် Level သို့ တိုးတက်မှု"} aria-valuemin={0} aria-valuemax={1000} aria-valuenow={levelProgress} className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-400 transition-all duration-300" style={{ width: `${levelProgress / 10}%` }} />
        </div>
        <div className="mt-1 flex items-center justify-between text-[9px] font-medium text-muted-foreground">
          <span>{creatorXp.toLocaleString()} XP</span>
          <span>{(1000 - levelProgress).toLocaleString()} XP {language === "en" ? "to next level" : "နောက် Level အထိ"}</span>
        </div>
      </div>
    </section>
  );

  return (
    <div className="app-shell flex min-h-screen w-full">
      <a href="#main-content" className="skip-link">{language === "en" ? "Skip to main content" : "အဓိကအကြောင်းအရာသို့ ကျော်ရန်"}</a>
      <aside aria-label={language === "en" ? "Desktop sidebar" : "Desktop လမ်းညွှန်"} inert={open} className="app-sidebar sticky top-0 hidden h-screen w-[286px] shrink-0 overflow-y-auto border-r border-sidebar-border lg:block">
        {brand}
        <div className="mx-5 h-px bg-gradient-to-r from-primary/30 via-sidebar-border to-transparent" />
        {side}
        <div className="px-6 pb-5 pt-2 text-[10px] font-medium tracking-wide text-muted-foreground/60">BURMA GAMEPLAY CREATOR · BETA</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label={language === "en" ? "Close navigation menu" : "Navigation မီနူးပိတ်ရန်"} className="absolute inset-0 cursor-default border-0 bg-black/75 p-0 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside ref={drawerRef} id="mobile-navigation-drawer" role="dialog" aria-modal="true" aria-label={language === "en" ? "Navigation menu" : "Navigation မီနူး"} tabIndex={-1} className="app-sidebar absolute inset-y-0 left-0 h-[100dvh] max-h-[100dvh] w-[min(86vw,320px)] touch-pan-y overflow-y-auto overscroll-contain border-r border-sidebar-border">
            <div className="flex items-center justify-between pr-3">
              {brand}
              <button ref={closeButtonRef} type="button" aria-label={language === "en" ? "Close" : "ပိတ်ရန်"} className="btn btn-ghost p-2" onClick={() => setOpen(false)}><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            {side}
          </aside>
        </div>
      )}
      <div inert={open} className="flex min-w-0 flex-1 flex-col">
        <header className="app-topbar sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3.5 lg:px-8">
          <div className="flex items-center gap-3">
            <button ref={menuButtonRef} type="button" aria-label={language === "en" ? "Open menu" : "Menu ဖွင့်ရန်"} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? "mobile-navigation-drawer" : undefined} className="btn btn-ghost p-2 lg:hidden" onClick={() => setOpen(true)}><Menu className="h-5 w-5" aria-hidden="true" /></button>
            <div className="hidden lg:block">
              <p className="font-display text-[10px] font-bold uppercase tracking-[.2em] text-muted-foreground">{language === "en" ? "Esports Creator Platform" : "ဂိမ်းဖန်တီးသူ ပလက်ဖောင်း"}</p>
              <p className="text-sm font-semibold text-foreground">{labels[path] ?? nav.find((item) => isActive(item.to))?.label ?? "Creator Workspace"}</p>
            </div>
            <span className="font-display text-sm font-extrabold tracking-wide lg:hidden">MY GAMING <span className="text-primary">AI AGENT</span></span>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-primary/15 bg-primary/[.06] px-3 py-1.5">
            <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_10px_#baff6a]" />
            <span className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">{language === "en" ? "Creator Mode" : "ဖန်တီးသူ Mode"}</span>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="app-main mx-auto w-full flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
