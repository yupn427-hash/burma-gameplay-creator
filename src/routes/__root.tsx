import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AppShell } from "../components/app/AppShell";
import { useUiLanguage } from "../components/app/ui";
import { Toaster } from "../components/ui/sonner";
import { getCreatorPreferences } from "../lib/creator-preferences";

function NotFoundComponent() {
  const en = useUiLanguage() === "en";
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{en ? "Page not found" : "စာမျက်နှာကို မတွေ့ပါ"}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {en ? "The page you're looking for doesn't exist or has been moved." : "သင်ရှာနေသော စာမျက်နှာ မရှိတော့ပါ သို့မဟုတ် နေရာပြောင်းထားပါသည်။"}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {en ? "Go home" : "ပင်မစာမျက်နှာသို့ ပြန်ရန်"}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const en = useUiLanguage() === "en";
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {en ? "This page didn't load" : "စာမျက်နှာ ဖွင့်မရပါ"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {en ? "Something went wrong on our end. You can try refreshing or head back home." : "အမှားတစ်ခု ဖြစ်ပွားသွားပါသည်။ ပြန်လည်ဖွင့်ကြည့်ပါ သို့မဟုတ် ပင်မစာမျက်နှာသို့ ပြန်သွားပါ။"}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {en ? "Try again" : "ထပ်ကြိုးစားရန်"}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {en ? "Go home" : "ပင်မစာမျက်နှာသို့ ပြန်ရန်"}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MY GAMING AI AGENT" },
      { name: "description", content: "ဂိမ်းဗီဒီယို နှင့် TikTok အတွက် မြန်မာ AI Dashboard" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;700&family=Noto+Sans+Myanmar:wght@400;600;700&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="my" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    const p = getCreatorPreferences();
    const root = document.documentElement;
    root.dataset.theme = p.theme;
    root.classList.toggle("dark", p.theme === "dark");
    root.dataset.accent = p.accent;
    root.dataset.density = p.density;
    root.dataset.motion = p.motion ? "on" : "off";
    root.style.colorScheme = p.theme;
    root.lang = p.language === "en" ? "en" : "my";
    const syncLanguage = () => { document.documentElement.lang = getCreatorPreferences().language === "en" ? "en" : "my"; };
    window.addEventListener("bgc-language-change", syncLanguage);
    window.addEventListener("bgc:preferences-updated", syncLanguage);
    return () => {
      window.removeEventListener("bgc-language-change", syncLanguage);
      window.removeEventListener("bgc:preferences-updated", syncLanguage);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AppShell><Outlet /></AppShell>
      <Toaster theme="dark" />
    </QueryClientProvider>
  );
}
