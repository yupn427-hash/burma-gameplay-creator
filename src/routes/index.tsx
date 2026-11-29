import { createFileRoute, Link } from "@tanstack/react-router";
import { nav } from "@/components/app/nav";
import { Lightbulb, Captions, Wand2, TrendingUp, Facebook } from "lucide-react";
import { seo } from "@/components/app/ui";

export const Route = createFileRoute("/")({
  head: () => seo("ပင်မ Dashboard", "Gaming Content နှင့် TikTok တိုးတက်ရေး Dashboard"),
  component: Home,
});

const mainFeatures = [
  { icon: Lightbulb, title: "Content အိုင်ဒီယာ", description: "ဂိမ်းနဲ့ကိုက်ညီတဲ့ ဗီဒီယိုအကြောင်းအရာ အိုင်ဒီယာအသစ်တွေ ရယူပါ။", to: "/ideas", action: "အိုင်ဒီယာ ရယူရန်" },
  { icon: Captions, title: "Caption နှင့် Hashtag", description: "သင့်ဗီဒီယိုအတွက် Caption နဲ့ Hashtag တွေ ဖန်တီးပါ။", to: "/captions", action: "Caption ဖန်တီးရန်" },
  { icon: Wand2, title: "တည်းဖြတ်ရေး အကူ", description: "ဗီဒီယိုတည်းဖြတ်မှုနဲ့ ဖန်တီးမှုဆိုင်ရာ အကြံဉာဏ်တွေ မေးမြန်းပါ။", to: "/editing", action: "အကူအညီ ရယူရန်" },
  { icon: TrendingUp, title: "TikTok တိုးတက်ရေး", description: "Content တိုးတက်စေဖို့ အကြံပြုချက်နဲ့ လုပ်ဆောင်ရမယ့် အစီအစဉ် ရယူပါ။", to: "/growth", action: "အကြံပြုချက် ရယူရန်" },
];

function Home() {
  return (
    <div className="space-y-6">
      <div className="hero-panel">
        <p className="font-display text-xs uppercase tracking-widest text-primary">Welcome, Gamer</p>
        <h1 className="mt-1 font-display text-2xl font-bold md:text-4xl">MY GAMING <span className="text-primary">AI AGENT</span></h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">Gaming Content အိုင်ဒီယာ ရယူပါ → Caption ရေးပါ → TikTok တင်ပါ။ သင့် Content ဖန်တီးမှုအဆင့်တိုင်းကို တစ်နေရာတည်းမှာ ကူညီပေးပါမည်။</p>
        <Link to="/ideas" className="btn btn-primary mt-4">စတင်အသုံးပြုရန်</Link>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">အဓိက လုပ်ဆောင်ချက်များ</h2>
          <p className="mt-1 text-sm text-muted-foreground">လိုအပ်တဲ့ ကိရိယာကို ရွေးပြီး ချက်ချင်း စတင်နိုင်ပါတယ်။</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {mainFeatures.map((feature) => (
            <div key={feature.to} className="panel flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <feature.icon className="h-5 w-5 text-primary" />
                <h3 className="font-semibold">{feature.title}</h3>
              </div>
              <p className="flex-1 text-sm leading-6 text-muted-foreground">{feature.description}</p>
              <Link to={feature.to} className="text-sm font-medium text-primary underline underline-offset-4">{feature.action}</Link>
            </div>
          ))}
        </div>
      </section>

      <section className="panel space-y-3">
        <h2 className="font-semibold">စတင်အသုံးပြုပုံ</h2>
        <ol className="grid gap-3 sm:grid-cols-3">
          <li className="rounded-lg bg-secondary p-3">
            <span className="text-xs font-semibold text-primary">အဆင့် ၁</span>
            <p className="mt-1 text-sm font-medium">ဂိမ်းနှင့် ရည်ရွယ်ချက် ရွေးပါ</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Content အိုင်ဒီယာ သို့မဟုတ် တိုးတက်ရေး ကိရိယာကို ဖွင့်ပါ။</p>
          </li>
          <li className="rounded-lg bg-secondary p-3">
            <span className="text-xs font-semibold text-primary">အဆင့် ၂</span>
            <p className="mt-1 text-sm font-medium">AI အကူအညီ ရယူပါ</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">လိုအပ်တဲ့ အချက်အလက်တွေ ဖြည့်ပြီး ရလဒ်ထုတ်ယူပါ။</p>
          </li>
          <li className="rounded-lg bg-secondary p-3">
            <span className="text-xs font-semibold text-primary">အဆင့် ၃</span>
            <p className="mt-1 text-sm font-medium">စစ်ဆေးပြီး အသုံးပြုပါ</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">ရလဒ်ကို ပြန်စစ်ဆေးပြီး လိုအပ်ပါက သိမ်းဆည်းထားပါ။</p>
          </li>
        </ol>
      </section>

      <section className="panel space-y-3">
        <h2 className="font-semibold">အခြား ကိရိယာများ</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {nav.filter((item) => ["/tiktok-analyzer", "/planner", "/saved", "/about"].includes(item.to)).map((item) => (
            <Link key={item.to} to={item.to} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-3 text-xs hover:text-primary">
              <item.icon className="h-4 w-4 shrink-0 text-primary" />{item.label}
            </Link>
          ))}
        </div>
      </section>

      <section className="panel space-y-3">
        <div>
          <h2 className="font-semibold">ဆက်သွယ်ရန်</h2>
          <p className="mt-1 text-sm text-muted-foreground">မေးမြန်းလိုသည်များနှင့် အကြံပြုချက်များအတွက် အောက်ပါ Platform များမှတစ်ဆင့် ဆက်သွယ်နိုင်ပါတယ်။</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <a href="https://www.facebook.com/share/1eNypTwiuN/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm font-medium hover:bg-secondary">
            <Facebook className="h-5 w-5 text-primary" />
            <span>Facebook Profile</span>
          </a>
          <a href="https://www.tiktok.com/@minayahok" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm font-medium hover:bg-secondary">
            <span className="flex h-5 w-5 items-center justify-center rounded bg-foreground text-xs font-bold text-background">♪</span>
            <span>TikTok @minayahok</span>
          </a>
        </div>
      </section>
    </div>
  );
}
