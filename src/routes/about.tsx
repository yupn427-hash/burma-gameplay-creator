import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { BookOpen, Lightbulb, Hash, Wand2, UserSearch, TrendingUp, CalendarDays, Bookmark, ShieldCheck } from "lucide-react";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/about")({
  head: () => seo("About — အကြောင်းအရာ", "About MY GAMING AI AGENT"),
  component: AboutPage,
});

const contentByLanguage = {
  my: {
    pageTitle: "About — အကြောင်းအရာ",
    pageDesc: "MY GAMING AI AGENT အကြောင်းနှင့် အသုံးပြုပုံကို လေ့လာရန်။",
    introTitle: "ဒီဝက်ဘ်ဆိုက်အကြောင်း",
    intro: "MY GAMING AI AGENT သည် ဂိမ်းကစားသူများနှင့် Gaming Content ဖန်တီးသူများအတွက် အထောက်အကူပြုရန် ရည်ရွယ်ထားသော ဝက်ဘ်အက်ပ်တစ်ခုဖြစ်သည်။ Content အိုင်ဒီယာ စဉ်းစားခြင်း၊ Caption ရေးသားခြင်း၊ တည်းဖြတ်ရေး လမ်းညွှန်ချက်ရယူခြင်းနှင့် TikTok အကောင့်ဆိုင်ရာ အချက်အလက်များကို သုံးသပ်ခြင်းတို့ကို တစ်နေရာတည်းတွင် လုပ်ဆောင်နိုင်ရန် စုစည်းထားသည်။",
    featuresTitle: "ပါဝင်သော လုပ်ဆောင်ချက်များ",
    safetyTitle: "အသုံးပြုရာတွင် သိထားရန်",
    safety: "AI မှရရှိသော အဖြေများသည် အထောက်အကူပြု အကြံပြုချက်များဖြစ်ပြီး အမြဲတမ်း မှန်ကန်မည်ဟု အာမမခံနိုင်ပါ။ ဂိမ်းအပ်ဒိတ်၊ Patch နှင့် TikTok ဆိုင်ရာ လက်ရှိအချက်အလက်များကို အရေးကြီးသည့်အခါ တရားဝင်ရင်းမြစ်များနှင့် ထပ်မံစစ်ဆေးပါ။ TikTok ချိတ်ဆက်မှုနှင့် ဒေတာအသုံးပြုမှုအကြောင်းကိုလည်း မိမိသဘောတူညီချက်များကို ဖတ်ရှုပြီးမှ အသုံးပြုပါ။",
    privacy: "ကိုယ်ရေးအချက်အလက် မူဝါဒ",
    terms: "အသုံးပြုမှု စည်းမျဉ်းများ",
    features: [
      ["အကြောင်းအရာ အိုင်ဒီယာ", "ဂိမ်းအမျိုးအစားနှင့် ရည်ရွယ်ချက်အလိုက် ဗီဒီယိုအိုင်ဒီယာများ စီစဉ်ပေးသည်။"],
      ["Caption နှင့် Hashtag", "ဗီဒီယိုအတွက် Caption နှင့် သက်ဆိုင်ရာ Hashtag များ ရေးသားရာတွင် ကူညီသည်။"],
      ["တည်းဖြတ်ရေး အကူ", "ဗီဒီယိုတည်းဖြတ်မှုနှင့် ဖန်တီးမှုဆိုင်ရာ မေးခွန်းများကို လမ်းညွှန်ပေးသည်။"],
      ["TikTok အကောင့် သုံးသပ်ချက်", "ချိတ်ဆက်ထားသော သို့မဟုတ် ကိုယ်တိုင်ထည့်သွင်းသော အချက်အလက်များအပေါ် အခြေခံ၍ သုံးသပ်ချက်ပေးသည်။"],
      ["တိုးတက်ရေး အကြံပြုချက်", "Content တိုးတက်စေရန် လက်တွေ့စမ်းသပ်နိုင်သော အကြံပြုချက်များ ပေးသည်။"],
      ["တင်ရန် အစီအစဉ်", "နေ့စဉ် Content တင်ရန် အစီအစဉ်များ စီစဉ်ရာတွင် ကူညီသည်။"],
      ["သိမ်းထားသော မှတ်တမ်းများ", "သိမ်းဆည်းထားသော AI ရလဒ်များကို ပြန်လည်ကြည့်ရှုနိုင်သည်။"],
    ],
  },
  en: {
    pageTitle: "About",
    pageDesc: "Learn about MY GAMING AI AGENT and how to use it.",
    introTitle: "About this website",
    intro: "MY GAMING AI AGENT is a web app designed to support gamers and gaming content creators. It brings together tools for brainstorming content ideas, writing captions, getting editing guidance, and reviewing TikTok account information.",
    featuresTitle: "Features",
    safetyTitle: "Important notes",
    safety: "AI responses are suggestions and are not guaranteed to be accurate. For important or current information about game updates, patches, and TikTok, verify details with official sources. Review the relevant consent and data-use information before connecting a TikTok account.",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    features: [
      ["Content Ideas", "Generate video ideas based on your game and goals."],
      ["Captions & Hashtags", "Get help writing captions and relevant hashtags for your videos."],
      ["Editing Assistant", "Get guidance on video editing and content creation questions."],
      ["TikTok Account Analysis", "Review connected TikTok account data or information you enter manually."],
      ["Growth Recommendations", "Get practical suggestions to help improve your content."],
      ["Content Planner", "Plan a daily schedule for publishing content."],
      ["Saved Results", "Return to AI results that you have saved."],
    ],
  },
};

const featureIcons = [Lightbulb, Hash, Wand2, UserSearch, TrendingUp, CalendarDays, Bookmark];

function AboutPage() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const t = contentByLanguage[language];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title={t.pageTitle} desc={t.pageDesc} />
        <div className="flex rounded-lg border border-border p-1" aria-label="Choose language">
          <button type="button" onClick={() => setLanguage("my")} aria-pressed={language === "my"} className={`rounded-md px-3 py-2 text-sm ${language === "my" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>မြန်မာ</button>
          <button type="button" onClick={() => setLanguage("en")} aria-pressed={language === "en"} className={`rounded-md px-3 py-2 text-sm ${language === "en" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>English</button>
        </div>
      </div>
      <section className="panel space-y-3">
        <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /><h2 className="font-semibold">{t.introTitle}</h2></div>
        <p className="text-sm leading-7 text-muted-foreground">{t.intro}</p>
      </section>
      <section className="panel space-y-3">
        <h2 className="font-semibold">{t.featuresTitle}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {t.features.map(([title, description], index) => {
            const Icon = featureIcons[index];
            return <div key={title} className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">{title}</h3></div>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">{description}</p>
            </div>;
          })}
        </div>
      </section>
      <section className="panel space-y-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">{t.safetyTitle}</h2></div>
        <p className="text-sm leading-7 text-muted-foreground">{t.safety}</p>
        <div className="flex flex-wrap gap-3 pt-1 text-sm">
          <Link to="/privacy" className="text-primary underline underline-offset-4">{t.privacy}</Link>
          <Link to="/terms" className="text-primary underline underline-offset-4">{t.terms}</Link>
        </div>
      </section>
    </div>
  );
}
