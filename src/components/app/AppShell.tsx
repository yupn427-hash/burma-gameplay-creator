import { Link, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Menu, X, Gamepad2, UserCircle } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { nav } from "./nav";

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const side = (
    <nav className="flex flex-col gap-1 p-3">
      {nav.map((n) => {
        const active = path === n.to;
        return (
          <Link key={n.to} to={n.to} onClick={() => setOpen(false)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${active ? "bg-sidebar-accent text-primary font-semibold" : "text-sidebar-foreground hover:bg-sidebar-accent/60"}`}>
            <n.icon className="h-4 w-4 shrink-0" />
            <span>{n.label}</span>
          </Link>
        );
      })}
      <Link to={user ? "/account" : "/auth"} onClick={() => setOpen(false)} className="mt-3 flex items-center gap-3 rounded-lg border border-sidebar-border px-3 py-2 text-sm text-accent hover:bg-sidebar-accent/60">
        <UserCircle className="h-4 w-4" />{user ? "ကျွန်ုပ်၏ အကောင့်" : "အကောင့်ဝင်ရန်"}
      </Link>
    </nav>
  );
  const brand = (
    <div className="flex items-center gap-2 px-4 py-4">
      <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground"><Gamepad2 className="h-5 w-5" /></div>
      <div className="font-display text-sm font-bold leading-tight tracking-wide">MY GAMING<br /><span className="text-primary">AI AGENT</span></div>
    </div>
  );
  return (
    <div className="flex min-h-screen w-full">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-sidebar-border bg-sidebar lg:block">
        {brand}{side}
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-background/80" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto border-r border-sidebar-border bg-sidebar">
            <div className="flex items-center justify-between pr-3">{brand}
              <button aria-label="ပိတ်ရန်" className="btn btn-ghost p-2" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            {side}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-background/90 px-4 py-3 backdrop-blur lg:hidden">
          <button aria-label="Menu ဖွင့်ရန်" className="btn btn-ghost p-2" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <span className="font-display font-bold">MY GAMING <span className="text-primary">AI AGENT</span></span>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
