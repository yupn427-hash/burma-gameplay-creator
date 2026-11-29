import { createFileRoute, Link } from "@tanstack/react-router";
import { nav } from "@/components/app/nav";
import { Lightbulb, Captions, Wand2, TrendingUp, Facebook, ArrowUpRight, BookOpen, Gamepad2, Target, Zap, ShieldCheck } from "lucide-react";
import { seo } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content နှင့် TikTok တိုးတက်ရေး Dashboard"),
  component: Home,
});

const mainFeatures = [
  { icon: Lightbulb, tag: "IDEA LAB", title: "Content အိုင်ဒီယာ", description: "သင့်ဂိမ်းနဲ့ကိုက်ညီတဲ့ ထူးခြားတဲ့ Gameplay Video အိုင်ဒီယာတွေ ဖန်တီးပါ။", to: "/ideas", action: "အိုင်ဒီယာ ရယူရန်", number: "01" },
  { icon: BookOpen, tag: "HERO INTEL", title: "Hero Encyclopedia", description: "ဂိမ်းအမျိုးအစားစုံက Hero တွေရဲ့ အချက်အလက်တွေကို လေ့လာပါ။", to: "/encyclopedia", action: "Hero ရှာဖွေရန်", number: "02" },
  { icon: Captions, tag: "CAPTION FORGE", title: "Caption နှင့် Hashtag", description: "Viewer တွေကို ဆွဲဆောင်နိုင်မယ့် Caption နဲ့ Hashtag တွေ ဖန်တီးပါ။", to: "/captions", action: "Caption ဖန်တီးရန်", number: "03" },
  { icon: Wand2, tag: "EDIT SUITE", title: "တည်းဖြတ်ရေး အကူ", description: "Editing flow၊ Hook နဲ့ Video storytelling အတွက် အကြံဉာဏ်ရယူပါ။", to: "/editing", action: "အကူအညီ ရယူရန်", number: "04" },
  { icon: TrendingUp, tag: "GROWTH OPS", title: "TikTok တိုးတက်ရေး", description: "Content Strategy နဲ့ လုပ်ဆောင်ရမယ့် အစီအစဉ်တွေ ရယူပါ။", to: "/growth", action: "အစီအစဉ် ရယူရန်", number: "05" },
];
function Home() {
  return (
    <div className="space-y-8">
      <section className="esports-hero p-6 sm:p-9 lg:p-11">
        <div className="relative z-10 max-w-2xl">
          <div className="esports-kicker">BURMA GAMEPLAY CREATOR · SEASON 01</div>
          <h1 className="mt-5 font-display text-3xl font-black leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
            PLAY HARD.<br /><span className="text-primary">CREATE</span> SMART.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
            Gameplay Creator တွေအတွက် AI Command Center။ အိုင်ဒီယာရှာဖွေခြင်းကနေ Caption၊ Editing နဲ့ TikTok Growth အထိ တစ်နေရာတည်းမှာ စီမံလိုက်ပါ။
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link to="/ideas" className="esports-action"> <Zap className="h-4 w-4" /> စတင်ဖန်တီးမယ် <ArrowUpRight className="h-4 w-4" /></Link>
            <Link to="/encyclopedia" className="esports-outline inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-foreground"><Gamepad2 className="h-4 w-4 text-primary" /> Hero Database</Link>
          </div>
        </div>
        <div className="relative z-10 mt-8 flex flex-wrap gap-2 border-t border-white/10 pt-5 sm:mt-10">
          <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-[10px] font-bold tracking-[.12em] text-slate-300">AI IDEA GENERATOR</span>
          <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-[10px] font-bold tracking-[.12em] text-slate-300">HERO ENCYCLOPEDIA</span>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-[10px] font-bold tracking-[.12em] text-primary">TIKTOK GROWTH TOOLS</span>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><div className="esports-kicker">YOUR LOADOUT</div><h2 className="mt-2 font-display text-xl font-extrabold tracking-wide text-foreground sm:text-2xl">CREATOR TOOLKIT</h2><p className="mt-1 text-sm text-muted-foreground">ဖန်တီးမှုအတွက် လိုအပ်တဲ့ Tools တွေကို ရွေးချယ်ပါ။</p></div>
          <span className="rounded-md border border-border bg-white/[.025] px-3 py-1.5 font-display text-[10px] font-bold tracking-widest text-muted-foreground">05 CORE TOOLS</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {mainFeatures.map((feature) => (
            <article key={feature.to} className="esports-panel group flex min-h-[220px] flex-col p-5">
              <div className="flex items-start justify-between">
                <div className="esports-icon"><feature.icon className="h-5 w-5" /></div>
                <span className="font-display text-2xl font-black text-white/10">{feature.number}</span>
              </div>
              <p className="mt-5 font-display text-[9px] font-bold tracking-[.2em] text-primary/80">{feature.tag}</p>
              <h3 className="mt-1 text-base font-bold text-foreground">{feature.title}</h3>
              <p className="mt-2 flex-1 text-xs leading-6 text-muted-foreground">{feature.description}</p>
              <Link to={feature.to} className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-primary transition-all group-hover:gap-3">{feature.action}<ArrowUpRight className="h-3.5 w-3.5" /></Link>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
        <div className="esports-panel p-5 sm:p-6">
          <div className="esports-kicker">MISSION BRIEFING</div>
          <h2 className="mt-2 text-lg font-bold">Content ဖန်တီးမှု Workflow</h2>
          <p className="mt-1 text-xs text-muted-foreground">အဆင့်လိုက်လုပ်ဆောင်ပြီး ကိုယ့်ရဲ့ Creator Workflow ကို တည်ဆောက်ပါ။</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 01</span><Target className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">အကြောင်းအရာ ရွေးပါ</p><p className="mt-1 text-xs leading-5 text-muted-foreground">ဂိမ်းနဲ့ ရည်ရွယ်ချက် သတ်မှတ်ပါ။</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 02</span><Zap className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">AI အကူအညီယူပါ</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Idea၊ Caption နဲ့ Editing အကြံရယူပါ။</p></li>
            <li className="esports-step"><span className="font-display text-[10px] font-bold tracking-widest text-primary">PHASE 03</span><ShieldCheck className="my-3 h-5 w-5 text-primary" /><p className="text-sm font-bold">စစ်ဆေးပြီး ထုတ်ဝေပါ</p><p className="mt-1 text-xs leading-5 text-muted-foreground">ရလဒ်ကို ပြန်စစ်ပြီး သိမ်းဆည်းပါ။</p></li>
          </ol>
        </div>
        <div className="esports-panel flex flex-col p-5 sm:p-6">
          <div className="esports-kicker">QUICK ACCESS</div>
          <h2 className="mt-2 text-lg font-bold">သင့် Workspace</h2>
          <p className="mt-1 text-xs text-muted-foreground">နေ့စဉ်အသုံးများတဲ့ နေရာတွေကို အမြန်ဖွင့်ပါ။</p>
          <div className="mt-5 grid flex-1 grid-cols-2 gap-2">
            {nav.filter((item) => ["/tiktok-analyzer", "/planner", "/saved", "/settings"].includes(item.to)).map((item) => (
              <Link key={item.to} to={item.to} className="esports-outline flex items-center gap-2 p-3 text-xs font-semibold text-foreground"><item.icon className="h-4 w-4 shrink-0 text-primary" />{item.label}</Link>
            ))}
          </div>
        </div>
      </section>

      <section className="esports-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div><div className="esports-kicker">COMMUNITY LINKS</div><h2 className="mt-2 font-bold">Creator Community နဲ့ ချိတ်ဆက်ပါ</h2><p className="mt-1 text-xs text-muted-foreground">မေးမြန်းချက်များနဲ့ အကြံပြုချက်များကို Social Platform များမှ ပေးပို့နိုင်ပါတယ်။</p></div>
        <div className="flex flex-wrap gap-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><Facebook className="h-4 w-4 text-primary" />Facebook</a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="esports-outline inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold"><span className="font-bold">♪</span>TikTok</a>
        </div>
      </section>
    </div>
  );
}
