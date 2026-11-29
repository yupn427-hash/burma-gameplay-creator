import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, ChevronDown, HelpCircle, MessageCircle, Send, Sparkles } from "lucide-react";
import { askEditing, type EditingExchange } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/contact")({
  head: () => seo("Contact Us · Help Center", "Website အတွင်း FAQ နှင့် AI အကူအညီ"),
  component: ContactPage,
});

const faq = [
  { category: "စတင်အသုံးပြုခြင်း", question: "Website ကို ဘယ်လိုစသုံးရမလဲ။", answer: "Dashboard က Creator Toolkit ထဲမှာ လိုချင်တဲ့ Tool ကို ရွေးပါ။ Content ဖန်တီးဖို့ Smart Content Studio၊ ဗီဒီယိုတည်းဖြတ်ရေးအတွက် Editing Assistant ကို စတင်အသုံးပြုနိုင်ပါတယ်။" },
  { category: "Content Studio", question: "Content Package တစ်ခုမှာ ဘာတွေပါလဲ။", answer: "Idea၊ Hook၊ ရိုက်ကူးရန်အစီအစဉ်၊ Script၊ Caption၊ Hashtag၊ CTA နဲ့ TikTok / Facebook Reels အလိုက် စာသားပြင်ဆင်ချက်တွေ ပါဝင်ပါတယ်။" },
  { category: "Content Studio", question: "ဖန်တီးထားတဲ့ Content ကို ဘယ်လိုသိမ်းမလဲ။", answer: "ရလဒ်တစ်ခုချင်းစီအောက်က Save Package ကိုနှိပ်ပါ။ သိမ်းဆည်းမှုအတွက် Website အကောင့်ဝင်ထားဖို့ လိုပါတယ်။" },
  { category: "Editing", question: "ဘယ် Editing App တွေကို အကူအညီပေးလဲ။", answer: "CapCut၊ VN၊ Premiere Pro၊ DaVinci Resolve စတဲ့ App တွေအတွက် Hook၊ Timeline၊ Subtitle၊ Audio နဲ့ Export Workflow အကြံပြုချက်တွေ မေးနိုင်ပါတယ်။ Menu နေရာတွေက App Version အလိုက် ကွာနိုင်ပါတယ်။" },
  { category: "TikTok", question: "TikTok အကောင့်ချိတ်ဖို့ Password ထည့်ရမလား။", answer: "မထည့်ပါနဲ့။ Settings မှာ တရားဝင် TikTok ချိတ်ဆက်မှုကို အသုံးပြုပါ။ သို့မဟုတ် ကိုယ်တိုင်သိထားတဲ့ Analytics ကို Manual Audit မှာ ဖြည့်နိုင်ပါတယ်။" },
  { category: "Planner", question: "Planner ထဲက အစီအစဉ်တွေ ဘယ်မှာသိမ်းထားလဲ။", answer: "လက်ရှိ Planner အစီအစဉ်တွေကို အသုံးပြုနေတဲ့ Browser ရဲ့ Local Storage ထဲမှာ သိမ်းထားပါတယ်။ Browser Data ရှင်းလိုက်ရင် ပျောက်နိုင်တဲ့အတွက် လိုအပ်တဲ့အချက်အလက်တွေကို သီးခြားမှတ်တမ်းထားပါ။" },
  { category: "Settings", question: "ဘာသာစကားနဲ့ Theme ကို ဘယ်လိုပြောင်းမလဲ။", answer: "Settings ကိုဖွင့်ပြီး Language၊ Theme၊ Accent နဲ့ Appearance ကို ပြင်ဆင်ကာ Save Changes ကိုနှိပ်ပါ။" },
  { category: "AI", question: "AI အဖြေတွေ အမြဲမှန်ပါသလား။", answer: "မဟုတ်ပါ။ AI အဖြေတွေမှာ အမှား သို့မဟုတ် ခေတ်မမီတဲ့အချက် ပါနိုင်ပါတယ်။ ဂိမ်း Patch၊ Platform စည်းမျဉ်းနဲ့ အရေးကြီးတဲ့အချက်တွေကို တရားဝင်ရင်းမြစ်နဲ့ ထပ်စစ်ပါ။" },
];

const faqEnglish: Record<string, { category: string; question: string; answer: string }> = {
  "Website ကို ဘယ်လိုစသုံးရမလဲ။": { category: "Getting Started", question: "How do I get started?", answer: "Choose a tool from Creator Toolkit on the Dashboard. Start with Smart Content Studio for content or Editing Assistant for video editing guidance." },
  "Content Package တစ်ခုမှာ ဘာတွေပါလဲ။": { category: "Content Studio", question: "What is included in a Content Package?", answer: "It includes an idea, hook, recording sequence, script, caption, hashtags, CTA, and platform-specific versions for TikTok and Facebook Reels." },
  "ဖန်တီးထားတဲ့ Content ကို ဘယ်လိုသိမ်းမလဲ။": { category: "Content Studio", question: "How do I save generated content?", answer: "Click Save Package below a generated result. You need to be signed in to your website account." },
  "ဘယ် Editing App တွေကို အကူအညီပေးလဲ။": { category: "Editing", question: "Which editing apps are supported?", answer: "You can ask for workflow suggestions for apps such as CapCut, VN, Premiere Pro, and DaVinci Resolve. Menus may differ by app version." },
  "TikTok အကောင့်ချိတ်ဖို့ Password ထည့်ရမလား။": { category: "TikTok", question: "Do I need to enter my TikTok password here?", answer: "No. Use the official TikTok connection from Settings, or enter analytics you already know in Manual Audit. Never share your password here." },
  "Planner ထဲက အစီအစဉ်တွေ ဘယ်မှာသိမ်းထားလဲ။": { category: "Planner", question: "Where are Planner items stored?", answer: "Planner items are currently stored in this browser's Local Storage. Clearing browser data may remove them, so keep a separate copy of anything important." },
  "ဘာသာစကားနဲ့ Theme ကို ဘယ်လိုပြောင်းမလဲ။": { category: "Settings", question: "How do I change the language and theme?", answer: "Open Settings, choose Language, Theme, Accent, or Appearance, then select Save Changes." },
  "AI အဖြေတွေ အမြဲမှန်ပါသလား။": { category: "AI", question: "Are AI answers always accurate?", answer: "No. AI can make mistakes or provide outdated information. Verify game patches, platform policies, and important details with official sources." },
};
\nfunction ContactPage() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [search, setSearch] = useState("");
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<EditingExchange[]>([]);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const aiHelpRef = useRef<HTMLElement | null>(null);
  useEffect(() => { setLanguage(getCreatorPreferences().language); }, []);
  const localizedFaq = useMemo(() => faq.map((item) => language === "en" ? { ...item, ...faqEnglish[item.question] } : item), [language]);
  const filtered = useMemo(() => localizedFaq.filter((item) => (item.question + item.answer + item.category).toLowerCase().includes(search.toLowerCase())), [localizedFaq, search]);
  const send = async (text = question) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true); setError(""); setQuestion("");
    aiHelpRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const prompt = "You are the MY GAMING AI AGENT website help-desk assistant, not only a video-editing tutor. Answer questions about using this website, every available creator tool, navigation, FAQ topics, and basic troubleshooting. Be friendly, concise, step-by-step, and answer in " + (language === "en" ? "English" : "Burmese") + ". If a feature is unavailable, say so honestly. Never ask for passwords, verification codes, or private account credentials.\n\nWebsite FAQ reference:\n" + localizedFaq.map((f) => f.question + " " + f.answer).join("\n") + "\n\nUser question: " + q;
    try {
      const result = await askEditing(prompt, history, language);
      const next = typeof result === "string" ? result : result.answer;
      setHistory((old) => [...old, { question: q, answer: next }].slice(-8));
      setAnswer(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : (language === "en" ? "The AI helper is temporarily unavailable." : "AI အကူအညီကို ယာယီအသုံးမပြုနိုင်ပါ။"));
      setQuestion(q);
    } finally { setBusy(false); }
  };
  return <div className="space-y-5">
    <PageHeader title={language === "en" ? "Contact Us · Help Center" : "Contact Us · အကူအညီစင်တာ"} desc={language === "en" ? "Find answers in the FAQ or ask the website AI helper without leaving this page." : "Website ကနေ ထွက်စရာမလိုဘဲ FAQ မှာ အဖြေရှာနိုင်သလို AI အကူအညီကိုလည်း တိုက်ရိုက်မေးနိုင်ပါတယ်။"}/>
    <section className="panel space-y-3">
      <div className="flex items-center gap-2"><HelpCircle className="h-5 w-5 text-primary"/><h2 className="font-semibold">{language === "en" ? "Frequently Asked Questions" : "မကြာခဏ မေးလေ့ရှိသော မေးခွန်းများ"}</h2></div>
      <input className="field" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={language === "en" ? "Search FAQs..." : "FAQ မေးခွန်းများ ရှာရန်..."}/>
      <div className="space-y-2">{filtered.map((item) => <details key={item.question} className="rounded-xl border border-border p-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold"><span><span className="mr-2 rounded bg-primary/10 px-2 py-1 text-[10px] text-primary">{item.category}</span>{item.question}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground"/></summary>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">{item.answer}</p>
        <button type="button" className="mt-2 text-xs font-bold text-primary" onClick={() => void send(item.question)} disabled={busy}>{language === "en" ? "Ask AI about this" : "ဒီအကြောင်း AI ကို မေးရန်"}</button>
      </details>)}{filtered.length === 0 && <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{language === "en" ? "No matching FAQ. Ask the AI helper below." : "ကိုက်ညီတဲ့ FAQ မတွေ့ပါ။ အောက်က AI အကူကို မေးနိုင်ပါတယ်။"}</p>}</div>
    </section>
    <section ref={aiHelpRef} id="ai-help" className="panel scroll-mt-24 space-y-4">
      <div className="flex items-center gap-2"><div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Bot className="h-5 w-5"/></div><div><h2 className="font-semibold">{language === "en" ? "Ask the AI Help Assistant" : "AI အကူအညီကို မေးမြန်းရန်"}</h2><p className="text-xs text-muted-foreground">{language === "en" ? "Website help, tool instructions, and troubleshooting." : "Website အသုံးပြုပုံ၊ Tool လမ်းညွှန်နဲ့ ပြဿနာဖြေရှင်းနည်းများ။"}</p></div></div>
      <div className="rounded-xl border border-border bg-secondary/30 p-3"><div className="flex items-center gap-2 text-xs font-semibold text-primary"><Sparkles className="h-4 w-4"/>{language === "en" ? "Suggested questions" : "မေးနိုင်တဲ့ မေးခွန်းများ"}</div><div className="mt-2 flex flex-wrap gap-2">{["Content Package ဘယ်လိုဖန်တီးမလဲ။","အဖြေတွေကို ဘယ်လိုသိမ်းမလဲ။","TikTok ချိတ်ဆက်ဖို့ ဘယ်လိုလုပ်ရမလဲ။"].map((q) => <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="rounded-full border border-border px-3 py-1.5 text-xs hover:border-primary/50 disabled:opacity-50">{q}</button>)}</div></div>
      {history.length > 0 && <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-border p-3">{history.map((item, i) => <div key={i} className="space-y-1 text-sm"><p className="font-semibold text-foreground"><MessageCircle className="mr-1 inline h-3.5 w-3.5 text-primary"/> {item.question}</p><p className="whitespace-pre-wrap pl-5 leading-7 text-muted-foreground">{item.answer}</p></div>)}</div>}
      {answer && <div className="rounded-xl border border-primary/20 bg-primary/[.04] p-3 text-sm leading-7"><p className="mb-2 text-xs font-bold text-primary">{language === "en" ? "AI RESPONSE" : "AI အဖြေ"}</p><p className="whitespace-pre-wrap">{answer}</p></div>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-2">
        <label htmlFor="help-question" className="text-sm font-medium">{language === "en" ? "Your question" : "မေးလိုတဲ့အကြောင်းအရာ"}</label>
        <textarea id="help-question" className="field min-h-24" maxLength={1200} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={language === "en" ? "How do I use the Content Studio?" : "ဥပမာ - Content Studio ကို ဘယ်လိုအသုံးပြုရမလဲ။"}/>
        <button type="submit" disabled={busy || !question.trim()} className="btn btn-primary"><Send className="h-4 w-4"/>{busy ? (language === "en" ? "Thinking..." : "စဉ်းစားနေသည်...") : (language === "en" ? "Ask AI" : "AI ကို မေးရန်")}</button>
      </form>
      <p className="text-xs leading-5 text-muted-foreground">{language === "en" ? "Do not enter passwords, verification codes, or sensitive account information. AI answers may need verification." : "Password၊ Verification Code နဲ့ ကိုယ်ရေးကိုယ်တာအချက်အလက်များ မထည့်ပါနဲ့။ AI အဖြေတွေကို လိုအပ်ပါက ထပ်မံစစ်ဆေးပါ။"}</p>
    </section>
  </div>;
}
