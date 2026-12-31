import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, Sparkles, AudioLines, Bookmark, CircleHelp, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { seo, useUiLanguage } from "@/components/app/ui-helpers";

export const Route = createFileRoute("/about")({
  head: () => seo("About — အကြောင်းအရာ", "About MY GAMING AI AGENT"),
  component: AboutPage,
});

const contentByLanguage = {
  my: {
    pageTitle: "About — အကြောင်းအရာ",
    pageDesc: "MY GAMING AI AGENT အကြောင်းနှင့် အသုံးပြုပုံကို လေ့လာရန်။",
    introTitle: "ဒီဝက်ဘ်ဆိုက်အကြောင်း",
    intro: "MY GAMING AI AGENT သည် ဂိမ်းကစားသူများနှင့် Gaming Content ဖန်တီးသူများအတွက် အထောက်အကူပြုရန် ရည်ရွယ်ထားသော ဝက်ဘ်အက်ပ်တစ်ခုဖြစ်သည်။ Content package ဖန်တီးခြင်း၊ AI Voice-over ထုတ်လုပ်ခြင်းနှင့် Hero အချက်အလက်များ ရှာဖွေခြင်းတို့ကို တစ်နေရာတည်းတွင် လုပ်ဆောင်နိုင်ရန် စုစည်းထားသည်။",
    featuresTitle: "ပါဝင်သော လုပ်ဆောင်ချက်များ",
    safetyTitle: "အသုံးပြုရာတွင် သိထားရန်",
    safety: "AI မှရရှိသော အဖြေများသည် အထောက်အကူပြု အကြံပြုချက်များဖြစ်ပြီး အမြဲတမ်း မှန်ကန်မည်ဟု အာမမခံနိုင်ပါ။ ဂိမ်းအပ်ဒိတ်၊ Patch နှင့် TikTok ဆိုင်ရာ လက်ရှိအချက်အလက်များကို အရေးကြီးသည့်အခါ တရားဝင်ရင်းမြစ်များနှင့် ထပ်မံစစ်ဆေးပါ။ TikTok ချိတ်ဆက်မှုနှင့် ဒေတာအသုံးပြုမှုအကြောင်းကိုလည်း မိမိသဘောတူညီချက်များကို ဖတ်ရှုပြီးမှ အသုံးပြုပါ။",
    privacy: "ကိုယ်ရေးအချက်အလက် မူဝါဒ",
    terms: "အသုံးပြုမှု စည်းမျဉ်းများ",
    features: [
      ["Gaming Creator Studio", "Idea၊ Script၊ Caption နှင့် Hashtag ပါဝင်သော Content package ၅ ခု ဖန်တီးပေးသည်။"],
      ["AI Voice-over Studio", "မြန်မာနှင့် English script များကို AI အသံအဖြစ် ပြောင်းပေးသည်။"],
      ["Hero Encyclopedia", "Dota 2၊ Mobile Legends နှင့် Honor of Kings hero အချက်အလက်များ ရှာဖွေနိုင်သည်။"],
      ["သိမ်းထားသော မှတ်တမ်းများ", "သိမ်းဆည်းထားသော AI ရလဒ်များကို ပြန်လည်ကြည့်ရှုနိုင်သည်။"],
      ["အကူအညီနှင့် ဆက်သွယ်ရန်", "အမေးများသော မေးခွန်းများနှင့် AI အကူအညီကို ရယူနိုင်သည်။"],
    ],
  },
  en: {
    pageTitle: "About",
    pageDesc: "Learn about MY GAMING AI AGENT and how to use it.",
    introTitle: "About this website",
    intro: "MY GAMING AI AGENT is a web app designed to support gamers and gaming content creators. It brings together tools for creating content packages, generating AI voice-over, and exploring hero information.",
    featuresTitle: "Features",
    safetyTitle: "Important notes",
    safety: "AI responses are suggestions and are not guaranteed to be accurate. For important or current information about game updates, patches, and TikTok, verify details with official sources. Review the relevant consent and data-use information before connecting a TikTok account.",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    features: [
      ["Gaming Creator Studio", "Create five content packages with ideas, scripts, captions, and hashtags."],
      ["AI Voice-over Studio", "Turn Burmese and English scripts into AI narration."],
      ["Hero Encyclopedia", "Explore hero information for Dota 2, Mobile Legends, and Honor of Kings."],
      ["Saved Results", "Return to AI results that you have saved."],
      ["Help & Contact", "Browse common questions and ask the AI assistant for help."],
    ],
  },
};

const featureIcons = [Sparkles, AudioLines, BookOpen, Bookmark, CircleHelp];

function AboutPage() {
  const language = useUiLanguage();
  const t = contentByLanguage[language];
  return (
    <div className="space-y-5">
      <PageHeader title={t.pageTitle} desc={t.pageDesc} />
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
