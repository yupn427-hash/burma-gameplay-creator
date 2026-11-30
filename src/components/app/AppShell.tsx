import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { Menu, X, Gamepad2, Radio, ChevronRight } from "lucide-react";
import { nav } from "./nav";
import { applySavedGlobalBackground } from "./GlobalBackgroundSettings";

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<"my" | "en">("my");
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
        .filter((element) => element.getClientRects().length > 0);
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

  const brand = (
    <Link to="/" onClick={() => setOpen(false)} className="flex items-center gap-3 px-5 py-5">
      <div className="app-brand-mark grid h-11 w-11 place-items-center rounded-xl"><Gamepad2 className="h-6 w-6" aria-hidden="true" /></div>
      <div className="min-w-0">
        <div className="font-display text-[13px] font-extrabold leading-tight tracking-[.08em] text-foreground">MY GAMING</div>
        <div className="font-display text-[13px] font-extrabold leading-tight tracking-[.08em] text-primary">AI AGENT</div>
        <div className="mt-1 text-[9px] font-bold uppercase tracking-[.2em] text-muted-foreground">{language === "en" ? "Esports Creator Hub" : "ဂိမ်းဖန်တီးသူ ပလက်ဖောင်း"}</div>
      </div>
    </Link>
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
