import { createFileRoute, Link } from "@tanstack/react-router";
import { demoDashboard } from "@/lib/services";
import { nav } from "@/components/app/nav";
import { DemoNotice, seo } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "ဂိမ်းဗီဒီယို ခွဲခြမ်းစိတ်ဖြာခြင်း၊ Highlight နှင့် TikTok တိုးတက်ရေး Dashboard"),
  component: Home,
});

function Home() {
  return (
    <div className="space-y-6">
      <div className="hero-panel">
        <p className="font-display text-xs uppercase tracking-widest text-primary">Welcome, Gamer</p>
        <h1 className="mt-1 font-display text-2xl font-bold md:text-4xl">MY GAMING <span className="text-primary">AI AGENT</span></h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">ဂိမ်းဗီဒီယို တင်ပါ → Highlight ရှာပါ → Caption ရေးပါ → TikTok တင်ပါ။ အဆင့်တိုင်း ရိုးရှင်းစွာ လမ်းညွှန်ပေးပါမည်။</p>
        <Link to="/analyzer" className="btn btn-primary mt-4">ဗီဒီယို စတင် တင်ရန်</Link>
      </div>
      <DemoNotice>အောက်ပါ ကိန်းဂဏန်းများသည် နမူနာ ဒေတာ ဖြစ်ပါသည်။</DemoNotice>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {demoDashboard.stats.map((s) => (
          <div key={s.label} className="panel">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="font-display text-2xl font-bold text-primary">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="panel">
          <h2 className="mb-3 font-semibold">လတ်တလော ဗီဒီယိုများ</h2>
          <ul className="space-y-2 text-sm">
            {demoDashboard.recent.map((r) => (
              <li key={r.name} className="flex justify-between rounded-lg bg-secondary px-3 py-2"><span className="truncate">{r.name}</span><span className={r.status === "ပြီးပါပြီ" ? "text-success" : "text-warning"}>{r.status}</span></li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h2 className="mb-3 font-semibold">အမြန် လုပ်ဆောင်ချက်များ</h2>
          <div className="grid grid-cols-2 gap-2">
            {nav.slice(1, 9).map((n) => (
              <Link key={n.to} to={n.to} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-xs hover:text-primary"><n.icon className="h-4 w-4 shrink-0 text-accent" />{n.label}</Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
