import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import {
  Menu,
  X,
  UserRound,
  Bookmark,
  CircleHelp,
  Info,
  Gamepad2,
  Sparkles,
  AudioLines,
  BookOpen,
  WandSparkles,
  Home,
  Settings,
} from "lucide-react";
import { nav } from "./nav";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<"my" | "en">("my");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menuButton = menuButtonRef.current;
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
      );
      if (focusable.length === 0) {
        event.preventDefault();
        drawerRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !drawerRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !drawerRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const scrollY = window.scrollY;
    const body = document.body;
    const root = document.documentElement;
    const previousBodyStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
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
      else menuButton?.focus();
    };
  }, [open]);

  useEffect(() => {
    const syncLanguage = () => setLanguage(getCreatorPreferences().language);
    syncLanguage();
    window.addEventListener("bgc-language-change", syncLanguage);
    window.addEventListener("bgc:preferences-updated", syncLanguage);
    return () => {
      window.removeEventListener("bgc-language-change", syncLanguage);
      window.removeEventListener("bgc:preferences-updated", syncLanguage);
    };
  }, []);

  const labels: Record<string, string> =
    language === "en"
      ? {
          "/": "Dashboard",
          "/voiceover": "AI Voice-over Studio",
          "/video-enhancer": "Video Quality Enhancer",
          "/ai-learning-memory": "AI Learning Memory",
          "/encyclopedia": "Hero Encyclopedia",
          "/settings": "Settings",
          "/ai-usage": "AI Usage & Limits",
          "/about": "About",
          "/contact": "Contact Us · AI Help",
          "/saved": "Saved Results",
          "/account": "Account",
        }
      : {};

  const path = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (to: string) =>
    to === "/" ? path === "/" : path === to || path.startsWith(to + "/");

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
    <nav
      aria-label={language === "en" ? "Main navigation" : "အဓိက လမ်းညွှန်မီနူး"}
      className="flex flex-col gap-1 px-3 pb-5"
    >
      <p className="px-3 pb-2 pt-3 text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">
        {language === "en" ? "Workspace" : "Workspace"}
      </p>
      <Link
        to="/"
        aria-current={isActive("/") ? "page" : undefined}
        onClick={() => setOpen(false)}
        className={
          "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
          (isActive("/")
            ? "app-nav-link-active font-bold text-primary"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
        }
      >
        <span className="nav-icon-chip" style={{ background: "linear-gradient(135deg,#34d399,#38bdf8)" }}><Home className="h-4 w-4" /></span>
        <span>{language === "en" ? "Home" : "ပင်မစာမျက်နှာ"}</span>
      </Link>
      <Link
        to="/saved"
        aria-current={isActive("/saved") ? "page" : undefined}
        onClick={() => setOpen(false)}
        className={
          "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
          (isActive("/saved")
            ? "app-nav-link-active font-bold text-primary"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
        }
      >
        <span className="nav-icon-chip" style={{ background: "linear-gradient(135deg,#fb7185,#f59e0b)" }}><Bookmark className="h-4 w-4" /></span>
        <span>{language === "en" ? "Saved Results" : "သိမ်းဆည်းထားသည်များ"}</span>
      </Link>
      <div className="my-3 h-px bg-sidebar-border" />
      <p className="px-3 pb-1 text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">
        {language === "en" ? "Creator Tools" : "Creator Tools"}
      </p>
      {(
        [
          {
            to: "/voiceover", tone: "linear-gradient(135deg,#ec4899,#a855f7)",
            icon: AudioLines,
            en: "AI Voice-over Studio",
            my: "AI Voice-over Studio",
          },
          { to: "/encyclopedia", tone: "linear-gradient(135deg,#38bdf8,#6366f1)", icon: BookOpen, en: "Hero Encyclopedia", my: "Hero Encyclopedia" },
          {
            to: "/video-enhancer", tone: "linear-gradient(135deg,#14b8a6,#22c55e)",
            icon: WandSparkles,
            en: "Video Quality Enhancer",
            my: "Video Quality Enhancer",
          },
        ] as const
      ).map((item) => (
        <Link
          key={item.to}
          to={item.to}
          aria-current={isActive(item.to) ? "page" : undefined}
          onClick={() => setOpen(false)}
          className={
            "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
            (isActive(item.to)
              ? "app-nav-link-active font-bold text-primary"
              : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
          }
        >
          <span className="nav-icon-chip" style={{ background: item.tone }}><item.icon className="h-4 w-4" /></span>
          <span>{language === "en" ? item.en : item.my}</span>
        </Link>
      ))}
      <div className="my-3 h-px bg-sidebar-border" />
      <p className="px-3 pb-1 text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">
        {language === "en" ? "Account" : "အကောင့်"}
      </p>
      <Link
        to="/settings"
        onClick={() => setOpen(false)}
        className={
          "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
          (isActive("/settings")
            ? "app-nav-link-active font-bold text-primary"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
        }
      >
        <span className="nav-icon-chip" style={{ background: "linear-gradient(135deg,#94a3b8,#64748b)" }}><UserRound className="h-4 w-4" /></span>
        <span>{language === "en" ? "Profile & Settings" : "Profile နှင့် ဆက်တင်"}</span>
      </Link>
      <Link
        to="/contact"
        onClick={() => setOpen(false)}
        className={
          "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
          (isActive("/contact")
            ? "app-nav-link-active font-bold text-primary"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
        }
      >
        <span className="nav-icon-chip" style={{ background: "linear-gradient(135deg,#f59e0b,#f97316)" }}><CircleHelp className="h-4 w-4" /></span>
        <span>{language === "en" ? "Help & Contact" : "အကူအညီနှင့် ဆက်သွယ်ရန်"}</span>
      </Link>
      <Link
        to="/about"
        onClick={() => setOpen(false)}
        className={
          "app-nav-link flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition " +
          (isActive("/about")
            ? "app-nav-link-active font-bold text-primary"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-foreground")
        }
      >
        <span className="nav-icon-chip" style={{ background: "linear-gradient(135deg,#818cf8,#38bdf8)" }}><Info className="h-4 w-4" /></span>
        <span>{language === "en" ? "About" : "အကြောင်းအရာ"}</span>
      </Link>
    </nav>
  );

  const brand = (
    <div className="mx-4 mb-3 mt-4 flex items-center gap-3 rounded-xl border border-sidebar-border bg-sidebar-accent/25 px-3 py-3">
      <span className="app-brand-mark grid h-9 w-9 shrink-0 place-items-center rounded-xl">
        <Gamepad2 className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-extrabold tracking-wide text-foreground">
          Burma
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {language === "en" ? "Gameplay Creator 🇲🇲" : "Gameplay Creator 🇲🇲"}
        </p>
      </div>
    </div>
  );

  return (
    <div className="app-shell flex min-h-screen w-full">
      <a href="#main-content" className="skip-link">
        {language === "en" ? "Skip to main content" : "အဓိကအကြောင်းအရာသို့ ကျော်ရန်"}
      </a>
      <aside
        aria-label={language === "en" ? "Desktop sidebar" : "Desktop လမ်းညွှန်"}
        inert={open}
        className="app-sidebar sticky top-0 hidden h-screen w-[220px] shrink-0 overflow-y-auto border-r border-sidebar-border lg:block"
      >
        {brand}
        <div className="mx-5 h-px bg-sidebar-border" />
        {side}
        <div className="px-5 pb-5 pt-2 text-xs font-medium tracking-wide text-muted-foreground/50">
          BURMA GAMEPLAY CREATOR
        </div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label={language === "en" ? "Close navigation menu" : "Navigation မီနူးပိတ်ရန်"}
            className="absolute inset-0 cursor-default border-0 bg-black/75 p-0 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          />
          <aside
            ref={drawerRef}
            id="mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={language === "en" ? "Navigation menu" : "Navigation မီနူး"}
            tabIndex={-1}
            className="app-sidebar absolute inset-y-0 left-0 h-[100dvh] max-h-[100dvh] w-[min(86vw,320px)] touch-pan-y overflow-y-auto overscroll-contain border-r border-sidebar-border"
          >
            <div className="flex items-center justify-between pr-3">
              {brand}
              <button
                ref={closeButtonRef}
                type="button"
                aria-label={language === "en" ? "Close" : "ပိတ်ရန်"}
                className="btn btn-ghost p-2"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {side}
          </aside>
        </div>
      )}
      <div inert={open} className="flex min-w-0 flex-1 flex-col">
        <header className="app-topbar sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3.5 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label={language === "en" ? "Open menu" : "Menu ဖွင့်ရန်"}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-controls={open ? "mobile-navigation-drawer" : undefined}
              className="btn btn-ghost min-h-11 min-w-11 p-2 lg:hidden"
              onClick={() => setOpen(true)}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="hidden lg:block">
              <p className="font-display text-xs font-bold uppercase tracking-[.2em] text-muted-foreground">
                {language === "en" ? "Welcome! 👋" : "ကြိုဆိုပါတယ်! 👋"}
              </p>
              <p className="text-sm font-semibold text-foreground">
                {labels[path] ??
                  nav.find((item) => isActive(item.to))?.label ??
                  "Gameplay Creator 🇲🇲"}
              </p>
            </div>
            <span className="font-display text-sm font-extrabold tracking-wide lg:hidden">
              Burma <span className="text-primary">Gameplay Creator</span>
            </span>
          </div>
          <div className="creator-mode-pill flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,.95)]"
            />
            <span className="text-xs font-bold uppercase tracking-[.15em] text-primary">
              {language === "en" ? "Creator Mode" : "ဖန်တီးသူ Mode"}
            </span>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="app-main mx-auto w-full flex-1 p-4 pb-28 sm:p-6 sm:pb-28 lg:p-8"
        >
          {children}
        </main>
      </div>
      <nav
        aria-label={language === "en" ? "Quick navigation" : "အမြန် လမ်းညွှန်"}
        className="app-bottom-nav lg:hidden"
      >
        {(
          [
            { to: "/", icon: Home, en: "Home", my: "ပင်မ" },
            { to: "/encyclopedia", icon: BookOpen, en: "Heroes", my: "Hero" },
            { to: "/voiceover", icon: AudioLines, en: "Voice", my: "အသံ" },
            { to: "/video-enhancer", icon: WandSparkles, en: "Enhance", my: "မြှင့်တင်" },
            { to: "/settings", icon: Settings, en: "Settings", my: "ဆက်တင်" },
          ] as const
        ).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            aria-current={isActive(item.to) ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <item.icon className="h-5 w-5" aria-hidden="true" />
            <span>{language === "en" ? item.en : item.my}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
