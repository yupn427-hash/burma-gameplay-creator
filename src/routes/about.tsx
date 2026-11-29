import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, Lightbulb, Hash, Wand2, UserSearch, TrendingUp, CalendarDays, Bookmark, ShieldCheck } from "lucide-react";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/about")({
  head: () => seo("About — အကြောင်းအရာ", "MY GAMING AI AGENT ၏ ရည်ရွယ်ချက်၊ လုပ်ဆောင်ချက်များနှင့် အသုံးပြုပုံ"),
  component: AboutPage,
});

const features = [
  { icon: Lightbulb, title: "အကြောင်းအရာ အိုင်ဒီယာ", description: "ဂိမ်းအမျိုးအစားနှင့် ရည်ရွယ်ချက်အလိုက် ဗီဒီယိုအိုင်ဒီယာများ စီစဉ်ပေးသည်။" },
  { icon: Hash, title: "Caption နှင့် Hashtag", description: "ဗီဒီယိုအတွက် Caption နှင့် သက်ဆိုင်ရာ Hashtag များ ရေးသားရာတွင် ကူညီသည်။" },
  { icon: Wand2, title: "တည်းဖြတ်ရေး အကူ", description: "ဗီဒီယိုတည်းဖြတ်မှုနှင့် ဖန်တီးမှုဆိုင်ရာ မေးခွန်းများကို လမ်းညွှန်ပေးသည်။" },
  { icon: UserSearch, title: "TikTok အကောင့် သုံးသပ်ချက်", description: "ချိတ်ဆက်ထားသော သို့မဟုတ် ကိုယ်တိုင်ထည့်သွင်းသော အချက်အလက်များအပေါ် အခြေခံ၍ သုံးသပ်ချက်ပေးသည်။" },
  { icon: TrendingUp, title: "တိုးတက်ရေး အကြံပြုချက်", description: "Content တိုးတက်စေရန် လက်တွေ့စမ်းသပ်နိုင်သော အကြံပြုချက်များ ပေးသည်။" },
  { icon: CalendarDays, title: "တင်ရန် အစီအစဉ်", description: "နေ့စဉ် Content တင်ရန် အစီအစဉ်များ စီစဉ်ရာတွင် ကူညီသည်။" },
  { icon: Bookmark, title: "သိမ်းထားသော မှတ်တမ်းများ", description: "သိမ်းဆည်းထားသော AI ရလဒ်များကို ပြန်လည်ကြည့်ရှုနိုင်သည်။" },
];

function AboutPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="About — အကြောင်းအရာ" desc="MY GAMING AI AGENT အကြောင်းနှင့် အသုံးပြုပုံကို လေ့လာရန်။" />
      <section className="panel space-y-3">
        <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /><h2 className="font-semibold">ဒီဝက်ဘ်ဆိုက်အကြောင်း</h2></div>
        <p className="text-sm leading-7 text-muted-foreground">MY GAMING AI AGENT သည် ဂိမ်းကစားသူများနှင့် Gaming Content ဖန်တီးသူများအတွက် အထောက်အကူပြုရန် ရည်ရွယ်ထားသော ဝက်ဘ်အက်ပ်တစ်ခုဖြစ်သည်။ Content အိုင်ဒီယာ စဉ်းစားခြင်း၊ Caption ရေးသားခြင်း၊ တည်းဖြတ်ရေး လမ်းညွှန်ချက်ရယူခြင်းနှင့် TikTok အကောင့်ဆိုင်ရာ အချက်အလက်များကို သုံးသပ်ခြင်းတို့ကို တစ်နေရာတည်းတွင် လုပ်ဆောင်နိုင်ရန် စုစည်းထားသည်။</p>
      </section>
      <section className="panel space-y-3">
        <h2 className="font-semibold">ပါဝင်သော လုပ်ဆောင်ချက်များ</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {features.map((item) => (
            <div key={item.title} className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-2"><item.icon className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">{item.title}</h3></div>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">{item.description}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="panel space-y-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">အသုံးပြုရာတွင် သိထားရန်</h2></div>
        <p className="text-sm leading-7 text-muted-foreground">AI မှရရှိသော အဖြေများသည် အထောက်အကူပြု အကြံပြုချက်များဖြစ်ပြီး အမြဲတမ်း မှန်ကန်မည်ဟု အာမမခံနိုင်ပါ။ ဂိမ်းအပ်ဒိတ်၊ Patch နှင့် TikTok ဆိုင်ရာ လက်ရှိအချက်အလက်များကို အရေးကြီးသည့်အခါ တရားဝင်ရင်းမြစ်များနှင့် ထပ်မံစစ်ဆေးပါ။ TikTok ချိတ်ဆက်မှုနှင့် ဒေတာအသုံးပြုမှုအကြောင်းကိုလည်း မိမိသဘောတူညီချက်များကို ဖတ်ရှုပြီးမှ အသုံးပြုပါ။</p>
        <div className="flex flex-wrap gap-3 pt-1 text-sm">
          <Link to="/privacy" className="text-primary underline underline-offset-4">ကိုယ်ရေးအချက်အလက် မူဝါဒ</Link>
          <Link to="/terms" className="text-primary underline underline-offset-4">အသုံးပြုမှု စည်းမျဉ်းများ</Link>
        </div>
      </section>
    </div>
  );
}
