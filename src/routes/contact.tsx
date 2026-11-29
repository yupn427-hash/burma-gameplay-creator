import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, ChevronDown, HelpCircle, Search, Send, Sparkles, ArrowRight, BookOpen, MessageCircle, RotateCcw } from "lucide-react";
import { askEditing, type EditingExchange } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/contact")({
  head: () => seo("Help Center · FAQ", "MY GAMING AI AGENT အသုံးပြုပုံ၊ FAQ နှင့် AI အကူအညီ"),
  component: ContactPage,
});

type HelpItem = {
  id: string;
  category: string;
  categoryEn: string;
  question: string;
  questionEn: string;
  answer: string;
  answerEn: string;
  steps: string[];
  stepsEn: string[];
  route?: "/ideas" | "/encyclopedia" | "/editing" | "/growth" | "/tiktok-analyzer" | "/planner" | "/saved" | "/settings";
  routeLabel?: string;
  routeLabelEn?: string;
};

const faq: HelpItem[] = [
  {
    id: "start", category: "စတင်အသုံးပြုခြင်း", categoryEn: "Getting Started",
    question: "Website ကို ဘယ်လိုစသုံးရမလဲ။", questionEn: "How do I get started?",
    answer: "Dashboard ကနေ Creator Toolkit ကို ရွေးပြီး လိုအပ်တဲ့ Tool ကို ဖွင့်နိုင်ပါတယ်။",
    answerEn: "Open the Creator Toolkit from the Dashboard and choose the tool you need.",
    steps: ["Dashboard ကိုဖွင့်ပါ။", "Creator Toolkit ထဲက သက်ဆိုင်ရာ Tool ကိုရွေးပါ။", "လိုအပ်တဲ့ အချက်အလက်ဖြည့်ပြီး Generate သို့မဟုတ် သက်ဆိုင်ရာ လုပ်ဆောင်ချက်ကို နှိပ်ပါ။"],
    stepsEn: ["Open the Dashboard.", "Choose a tool from Creator Toolkit.", "Enter the requested details and select Generate or the relevant action."],
  },
  {
    id: "content-package", category: "Creator Tools", categoryEn: "Creator Tools",
    question: "Content Package ကို ဘယ်လိုဖန်တီးမလဲ။", questionEn: "How do I create a Content Package?",
    answer: "Smart Content Studio မှာ ဂိမ်းနဲ့ ဗီဒီယိုအကြောင်းအရာကို ဖြည့်ပြီး Content Package ဖန်တီးနိုင်ပါတယ်။",
    answerEn: "Use Smart Content Studio to describe your game and video topic, then generate a content package.",
    steps: ["Smart Content Studio ကိုဖွင့်ပါ။", "Game name နဲ့ Topic ကို မဖြစ်မနေဖြည့်ပါ။", "Platform၊ Video duration နဲ့ Content tone ကိုရွေးပါ။", "Generate Content ကိုနှိပ်ပါ။ ရလာတဲ့ Package တွေကို စစ်ဆေးပြီး လိုအပ်သလို ပြင်ဆင်ပါ။"],
    stepsEn: ["Open Smart Content Studio.", "Enter the game name and topic; both are required.", "Choose the platform, video duration, and content tone.", "Select Generate Content, then review and edit the packages."],
    route: "/ideas", routeLabel: "Content Studio ဖွင့်ရန်", routeLabelEn: "Open Content Studio",
  },
  {
    id: "ideas", category: "Creator Tools", categoryEn: "Creator Tools",
    question: "Gameplay Video အိုင်ဒီယာတွေ ဘယ်မှာရနိုင်လဲ။", questionEn: "Where can I generate gameplay video ideas?",
    answer: "Content Studio က သင့်ဂိမ်းနဲ့ Topic အပေါ်မူတည်ပြီး Idea၊ Hook၊ Script နဲ့ Caption ပါတဲ့ Package များ ဖန်တီးပေးနိုင်ပါတယ်။",
    answerEn: "Content Studio can create packages with ideas, hooks, scripts, and captions based on your game and topic.",
    steps: ["Content Studio ကိုဖွင့်ပါ။", "ဂိမ်းအမည်နဲ့ ဖန်တီးလိုတဲ့အကြောင်းအရာကို ဖြည့်ပါ။", "Generate Content ကိုနှိပ်ပြီး ရလဒ်များကို ကြည့်ပါ။"],
    stepsEn: ["Open Content Studio.", "Enter your game and the topic you want to create.", "Select Generate Content and review the results."],
    route: "/ideas", routeLabel: "Content Studio သို့သွားရန်", routeLabelEn: "Go to Content Studio",
  },
  {
    id: "save", category: "သိမ်းဆည်းထားသော ရလဒ်များ", categoryEn: "Saving & Results",
    question: "ဖန်တီးထားတဲ့ Content ကို ဘယ်လိုသိမ်းမလဲ။", questionEn: "How do I save generated content?",
    answer: "ရလဒ်တစ်ခုချင်းစီမှာ ပါတဲ့ Save ခလုတ်ကို အသုံးပြုပါ။ Account ထဲသိမ်းဆည်းတဲ့ လုပ်ဆောင်ချက်အတွက် အကောင့်ဝင်ထားဖို့ လိုနိုင်ပါတယ်။",
    answerEn: "Use the Save button on the generated result. Saving to your account may require you to sign in.",
    steps: ["သိမ်းလိုတဲ့ ရလဒ်ကို ရှာပါ။", "ရလဒ်အောက်က Save ခလုတ်ကို နှိပ်ပါ။", "အောင်မြင်ကြောင်း အသိပေးချက်ကို စစ်ဆေးပါ။"],
    stepsEn: ["Find the result you want to keep.", "Select its Save button.", "Check the confirmation message."],
    route: "/saved", routeLabel: "သိမ်းထားသော ရလဒ်များ", routeLabelEn: "View saved results",
  },
  {
    id: "editing", category: "Editing", categoryEn: "Editing",
    question: "ဘယ် Video Editing App တွေအတွက် အကူအညီရနိုင်လဲ။", questionEn: "Which video editing apps can the assistant help with?",
    answer: "CapCut၊ VN၊ Premiere Pro နဲ့ DaVinci Resolve စတဲ့ App များအတွက် Editing Workflow၊ Subtitle၊ Audio နဲ့ Storytelling အကြံပြုချက်တွေ မေးနိုင်ပါတယ်။ App Version အလိုက် Menu နေရာကွာနိုင်ပါတယ်။",
    answerEn: "You can ask for workflow, subtitle, audio, and storytelling guidance for apps such as CapCut, VN, Premiere Pro, and DaVinci Resolve. Menus vary by app version.",
    steps: ["Editing Assistant ကိုဖွင့်ပါ။", "အသုံးပြုနေတဲ့ App နဲ့ လုပ်ချင်တဲ့အလုပ်ကို ဖော်ပြပါ။", "လိုအပ်ရင် Video အရှည်၊ ရည်ရွယ်ချက်နဲ့ လိုချင်တဲ့ပုံစံကိုပါ ထည့်မေးပါ။"],
    stepsEn: ["Open Editing Assistant.", "Name your editing app and describe what you want to do.", "If useful, include the video length, goal, and preferred style."],
    route: "/editing", routeLabel: "Editing Assistant ဖွင့်ရန်", routeLabelEn: "Open Editing Assistant",
  },
  {
    id: "hero", category: "Creator Tools", categoryEn: "Creator Tools",
    question: "Hero Encyclopedia ကို ဘယ်လိုအသုံးပြုမလဲ။", questionEn: "How do I use Hero Encyclopedia?",
    answer: "ဂိမ်းအမည်နဲ့ Hero သို့မဟုတ် Character အမည်ကို ထည့်ပြီး အချက်အလက်ရှာဖွေနိုင်ပါတယ်။ မသေချာတဲ့အချက်တွေကို AI က အတည်မပြုနိုင်ကြောင်း ဖော်ပြသင့်ပါတယ်။",
    answerEn: "Enter a game name and a hero or character name to request an overview. Unverified details should be identified as uncertain.",
    steps: ["Hero Encyclopedia ကိုဖွင့်ပါ။", "Game နဲ့ Hero / Character အမည်ကို ထည့်ပါ။", "ရှာဖွေမှုကို စတင်ပြီး ရလဒ်နဲ့ Patch ဆိုင်ရာ သတိပြုချက်တွေကို စစ်ဆေးပါ။"],
    stepsEn: ["Open Hero Encyclopedia.", "Enter the game and hero or character name.", "Run the lookup and review the result and patch-related cautions."],
    route: "/encyclopedia", routeLabel: "Hero Encyclopedia ဖွင့်ရန်", routeLabelEn: "Open Hero Encyclopedia",
  },
  {
    id: "planner", category: "Planner", categoryEn: "Planner",
    question: "Content Planner မှာ အစီအစဉ် ဘယ်လိုထည့်မလဲ။", questionEn: "How do I add an item to Content Planner?",
    answer: "Content Studio ရလဒ်များမှ Planner ထဲသို့ ထည့်နိုင်ပြီး Planner စာမျက်နှာမှာလည်း အစီအစဉ်များကို စီမံနိုင်ပါတယ်။",
    answerEn: "You can add items from Content Studio results and manage your schedule on the Planner page.",
    steps: ["Content Studio ရလဒ်ထဲက Planner သို့ထည့်ရန် လုပ်ဆောင်ချက်ကို အသုံးပြုပါ။", "Planner ကိုဖွင့်ပြီး ထည့်ထားတဲ့ အစီအစဉ်ကို စစ်ဆေးပါ။", "လက်ရှိသိမ်းဆည်းမှုသည် ဒီ Browser ပေါ်မူတည်နိုင်သောကြောင့် အရေးကြီးတဲ့ အစီအစဉ်တွေကို သီးခြားမှတ်တမ်းထားပါ။"],
    stepsEn: ["Use the add-to-planner action on a Content Studio result.", "Open Planner and review the scheduled item.", "Because current storage may be browser-based, keep a separate copy of important plans."],
    route: "/planner", routeLabel: "Planner ဖွင့်ရန်", routeLabelEn: "Open Planner",
  },
  {
    id: "tiktok", category: "TikTok & Growth", categoryEn: "TikTok & Growth",
    question: "TikTok အကောင့်ချိတ်ဖို့ Password ထည့်ရမလား။", questionEn: "Should I enter my TikTok password here?",
    answer: "မထည့်ပါနဲ့။ Password သို့မဟုတ် Verification Code ကို Website Help Chat မှာ မပေးပါနဲ့။ တရားဝင် OAuth ချိတ်ဆက်မှုရှိပါက TikTok ရဲ့ ကိုယ်ပိုင် Login စာမျက်နှာမှာသာ ခွင့်ပြုပါ။",
    answerEn: "No. Never share your password or verification code in this website's help chat. If an official OAuth connection is available, authorize it only on TikTok's own sign-in page.",
    steps: ["TikTok Creator Hub ကိုဖွင့်ပါ။", "တရားဝင် Connect လုပ်ဆောင်ချက်ရှိပါက TikTok ရဲ့ ကိုယ်ပိုင်စာမျက်နှာတွင်သာ ခွင့်ပြုပါ။", "မချိတ်ဆက်လိုပါက ကိုယ်တိုင်သိထားသော ကိန်းဂဏန်းများဖြင့် Manual Audit ကို အသုံးပြုနိုင်ပါတယ်။"],
    stepsEn: ["Open TikTok Creator Hub.", "If an official connection is offered, authorize it only on TikTok's own page.", "If you do not connect, use Manual Audit with metrics you already know."],
    route: "/tiktok-analyzer", routeLabel: "TikTok Creator Hub ဖွင့်ရန်", routeLabelEn: "Open TikTok Creator Hub",
  },
  {
    id: "analytics", category: "TikTok & Growth", categoryEn: "TikTok & Growth",
    question: "TikTok အချက်အလက်တွေကို AI က အလိုအလျောက်ရယူသလား။", questionEn: "Does AI automatically retrieve my TikTok analytics?",
    answer: "မဟုတ်ပါ။ Manual Audit မှာ ကိုယ်တိုင်ထည့်တဲ့ အချက်အလက်ကိုသာ သုံးသပ်နိုင်ပြီး တရားဝင်ချိတ်ဆက်မှုမှ ရရှိတဲ့ အချက်အလက်ကိုလည်း ခွင့်ပြုချက်နဲ့သာ ရယူသင့်ပါတယ်။",
    answerEn: "No. Manual Audit reviews the metrics you enter. Data from an official connection should only be accessed with your authorization.",
    steps: ["TikTok Creator Hub ကိုဖွင့်ပါ။", "Manual Audit ကိုရွေးပြီး ကိုယ်တိုင်သိထားတဲ့ Metrics တွေကို ဖြည့်ပါ။", "Run Manual Audit ကိုနှိပ်ပြီး ရလဒ်ကို သုံးသပ်ပါ။"],
    stepsEn: ["Open TikTok Creator Hub.", "Choose Manual Audit and enter metrics you know.", "Select Run Manual Audit and review the result."],
    route: "/tiktok-analyzer", routeLabel: "Manual Audit သို့သွားရန်", routeLabelEn: "Go to Manual Audit",
  },
  {
    id: "settings", category: "အကောင့်နှင့် Settings", categoryEn: "Account & Settings",
    question: "ဘာသာစကားနဲ့ Theme ကို ဘယ်လိုပြောင်းမလဲ။", questionEn: "How do I change the language and theme?",
    answer: "Settings စာမျက်နှာမှာ ရရှိနိုင်တဲ့ Language၊ Theme၊ Accent နဲ့ Appearance ရွေးချယ်စရာတွေကို ပြင်ဆင်နိုင်ပါတယ်။",
    answerEn: "Use the available Language, Theme, Accent, and Appearance options on the Settings page.",
    steps: ["Settings ကိုဖွင့်ပါ။", "ပြောင်းလိုတဲ့ ရွေးချယ်စရာကို သတ်မှတ်ပါ။", "Save Changes ခလုတ်ရှိပါက နှိပ်ပြီး ပြောင်းလဲမှုကို စစ်ဆေးပါ။"],
    stepsEn: ["Open Settings.", "Choose the preferences you want to change.", "If a Save Changes button is shown, select it and verify the update."],
    route: "/settings", routeLabel: "Settings ဖွင့်ရန်", routeLabelEn: "Open Settings",
  },
  {
    id: "ai", category: "AI နှင့် ပြဿနာဖြေရှင်းခြင်း", categoryEn: "AI & Troubleshooting",
    question: "AI အဖြေတွေ အမြဲမှန်ပါသလား။", questionEn: "Are AI answers always accurate?",
    answer: "မဟုတ်ပါ။ AI မှားယွင်းခြင်း သို့မဟုတ် အချက်အလက်ဟောင်းများ ပေးခြင်း ဖြစ်နိုင်ပါတယ်။ ဂိမ်း Patch၊ Platform စည်းမျဉ်းနဲ့ အရေးကြီးတဲ့အချက်တွေကို တရားဝင်ရင်းမြစ်နဲ့ ထပ်စစ်ပါ။",
    answerEn: "No. AI can make mistakes or provide outdated information. Verify game patches, platform policies, and important details with official sources.",
    steps: ["မေးခွန်းကို ပိုတိကျအောင် ဂိမ်း၊ App Version နဲ့ လုပ်ချင်တဲ့ရလဒ်ကို ထည့်ရေးပါ။", "အဖြေထဲက မသေချာတဲ့အချက်တွေကို တရားဝင်ရင်းမြစ်နဲ့ စစ်ဆေးပါ။"],
    stepsEn: ["Make your question specific by including the game, app version, and desired outcome.", "Verify uncertain claims with official sources."],
  },
  {
    id: "error", category: "AI နှင့် ပြဿနာဖြေရှင်းခြင်း", categoryEn: "AI & Troubleshooting",
    question: "AI မဖြေဘဲ Error ပြရင် ဘာလုပ်ရမလဲ။", questionEn: "What should I do if the AI returns an error?",
    answer: "ခဏစောင့်ပြီး ပြန်မေးကြည့်ပါ။ မဖြစ်သေးပါက အင်တာနက်ချိတ်ဆက်မှုနဲ့ စာမျက်နှာကို ပြန်ဖွင့်ကြည့်ပါ။",
    answerEn: "Wait briefly and try again. If the problem continues, check your connection and reload the page.",
    steps: ["မေးခွန်းကို မိတ္တူကူးထားပါ။", "အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပြီး စာမျက်နှာကို ပြန်ဖွင့်ပါ။", "မေးခွန်းကို တိုတိုနဲ့ တိတိကျကျ ပြန်ပို့ပါ။", "ဆက်လက်ဖြစ်နေပါက Error စာသားကို Password သို့မဟုတ် ကိုယ်ရေးအချက်အလက်မပါဘဲ Support ထံ ပေးပို့ပါ။"],
    stepsEn: ["Copy your question so you do not lose it.", "Check your internet connection and reload the page.", "Retry with a shorter, more specific question.", "If it persists, share the error text with support without including passwords or personal information."],
  },
];

const categories = [
  { id: "all", my: "အားလုံး", en: "All topics" },
  { id: "စတင်အသုံးပြုခြင်း", my: "စတင်အသုံးပြုခြင်း", en: "Getting Started" },
  { id: "Creator Tools", my: "Creator Tools", en: "Creator Tools" },
  { id: "Editing", my: "Editing", en: "Editing" },
  { id: "သိမ်းဆည်းထားသော ရလဒ်များ", my: "သိမ်းဆည်းမှု", en: "Saving & Results" },
  { id: "Planner", my: "Planner", en: "Planner" },
  { id: "TikTok & Growth", my: "TikTok & Growth", en: "TikTok & Growth" },
  { id: "အကောင့်နှင့် Settings", my: "အကောင့်နှင့် Settings", en: "Account & Settings" },
  { id: "AI နှင့် ပြဿနာဖြေရှင်းခြင်း", my: "AI / ပြဿနာဖြေရှင်းခြင်း", en: "AI & Troubleshooting" },
];

function ContactPage() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<EditingExchange[]>([]);
  const [answer, setAnswer] = useState("");
  const [askedQuestion, setAskedQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const aiHelpRef = useRef<HTMLElement | null>(null);

  useEffect(() => { setLanguage(getCreatorPreferences().language); }, []);

  const filtered = useMemo(() => faq.filter((item) => {
    const matchesCategory = category === "all" || item.category === category;
    const haystack = [item.question, item.questionEn, item.answer, item.answerEn, item.category, item.categoryEn].join(" ").toLowerCase();
    return matchesCategory && haystack.includes(search.trim().toLowerCase());
  }), [category, search]);

  const send = async (text = question) => {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setError("");
    setAnswer("");
    setAskedQuestion(q);
    setQuestion("");
    aiHelpRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const reference = faq.map((f) => language === "en"
      ? `[${f.categoryEn}] ${f.questionEn} ${f.answerEn} Steps: ${f.stepsEn.join(" ")}`
      : `[${f.category}] ${f.question} ${f.answer} လုပ်ဆောင်ရန်: ${f.steps.join(" ")}`).join("\n");
    const prompt = `You are the MY GAMING AI AGENT website Help Center assistant. Answer questions about the actual website tools and their usage. Use the FAQ reference below as the primary product documentation. Be accurate and beginner-friendly. Answer the specific question first, then give numbered steps when useful. Do not invent features, buttons, routes, integrations, or account behavior not stated in the reference. If information is missing, say that it is not confirmed and suggest the safest next step. Never ask for passwords, verification codes, payment details, or private credentials. Do not claim to perform actions on the user's account.\n\nHelp Center reference:\n${reference}\n\nUser question: ${q}`;
    try {
      const next = await askEditing(prompt, history, language);
      setHistory((old) => [...old, { question: q, answer: next }].slice(-8));
      setAnswer(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : (language === "en" ? "The AI helper is temporarily unavailable. Please try again." : "AI အကူအညီကို ယာယီအသုံးမပြုနိုင်ပါ။ ခဏကြာပြီး ပြန်မေးကြည့်ပါ။"));
      setQuestion(q);
    } finally {
      setBusy(false);
    }
  };

  const en = language === "en";
  const suggestions = en
    ? ["How do I create a content package?", "Where can I find saved results?", "How can I use TikTok Manual Audit?"]
    : ["Content Package ဘယ်လိုဖန်တီးမလဲ။", "သိမ်းထားတဲ့ ရလဒ်တွေ ဘယ်မှာကြည့်မလဲ။", "TikTok Manual Audit ကို ဘယ်လိုသုံးမလဲ။"];

  return (
    <div className="space-y-5">
      <PageHeader
        title={en ? "Help Center & FAQ" : "အကူအညီစင်တာနှင့် FAQ"}
        desc={en ? "Browse step-by-step guides, search common questions, or ask the website AI assistant." : "မေးလေ့ရှိတဲ့ မေးခွန်းတွေကို ရှာဖွေဖတ်ရှုပါ။ အဆင့်လိုက်လမ်းညွှန်ချက်များ သို့မဟုတ် Website AI အကူအညီကို အသုံးပြုနိုင်ပါတယ်။"}
      />

      <section className="panel space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" />
          <div>
            <h2 className="font-semibold">{en ? "Browse help topics" : "အကူအညီအကြောင်းအရာများ"}</h2>
            <p className="text-xs text-muted-foreground">{en ? `${filtered.length} of ${faq.length} guides` : `${faq.length} ခုထဲမှ ${filtered.length} ခုကို ပြသနေသည်`}</p>
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input className="field pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={en ? "Search questions, tools, or topics..." : "မေးခွန်း၊ Tool သို့မဟုတ် အကြောင်းအရာ ရှာရန်..."} />
        </div>

        <div className="flex flex-wrap gap-2">
          {categories.map((item) => (
            <button key={item.id} type="button" onClick={() => setCategory(item.id)} aria-pressed={category === item.id}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${category === item.id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}>
              {en ? item.en : item.my}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {filtered.map((item) => (
            <details key={item.id} className="group rounded-xl border border-border p-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
                <span className="min-w-0"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary">{en ? item.categoryEn : item.category}</span>{en ? item.questionEn : item.question}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3 space-y-3 border-t border-border pt-3">
                <p className="text-sm leading-7 text-muted-foreground">{en ? item.answerEn : item.answer}</p>
                <div>
                  <p className="mb-2 text-xs font-semibold">{en ? "Step-by-step" : "လုပ်ဆောင်ရန် အဆင့်များ"}</p>
                  <ol className="list-decimal space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
                    {(en ? item.stepsEn : item.steps).map((step, index) => <li key={index}>{step}</li>)}
                  </ol>
                </div>
                <div className="flex flex-wrap gap-3">
                  {item.route && <Link to={item.route} className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">{en ? item.routeLabelEn : item.routeLabel}<ArrowRight className="h-3.5 w-3.5" /></Link>}
                  <button type="button" className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-primary disabled:opacity-50" onClick={() => void send(en ? item.questionEn : item.question)} disabled={busy}>
                    <MessageCircle className="h-3.5 w-3.5" />{en ? "Ask AI about this" : "ဒီအကြောင်း AI ကို မေးရန်"}
                  </button>
                </div>
              </div>
            </details>
          ))}
          {filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-border p-5 text-center">
              <p className="text-sm font-medium">{en ? "No matching help article found." : "ကိုက်ညီတဲ့ အကူအညီ မတွေ့ပါ။"}</p>
              <p className="mt-1 text-xs text-muted-foreground">{en ? "Try another keyword or ask the AI assistant below." : "အခြားစကားလုံးနဲ့ ရှာပါ၊ ဒါမှမဟုတ် အောက်က AI ကို မေးပါ။"}</p>
              <button type="button" className="mt-3 text-xs font-bold text-primary" onClick={() => { setCategory("all"); setSearch(""); }}>{en ? "Clear filters" : "ရှာဖွေမှု ရှင်းလင်းရန်"}</button>
            </div>
          )}
        </div>
      </section>

      <section ref={aiHelpRef} id="ai-help" className="panel scroll-mt-24 space-y-4">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Bot className="h-5 w-5" /></div>
          <div>
            <h2 className="font-semibold">{en ? "AI Help Assistant" : "AI အကူအညီပေးသူ"}</h2>
            <p className="text-xs text-muted-foreground">{en ? "Ask about website tools, steps, and common issues." : "Website Tool အသုံးပြုပုံ၊ လုပ်ဆောင်ရန်အဆင့်များနဲ့ အခက်အခဲများကို မေးနိုင်ပါတယ်။"}</p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-secondary/30 p-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary"><Sparkles className="h-4 w-4" />{en ? "Try asking" : "အောက်ပါမေးခွန်းများကို စမ်းမေးနိုင်ပါတယ်"}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((q) => <button key={q} type="button" onClick={() => void send(q)} disabled={busy} className="rounded-full border border-border px-3 py-1.5 text-xs hover:border-primary/50 disabled:opacity-50">{q}</button>)}
          </div>
        </div>

        {askedQuestion && <div className="rounded-xl border border-border p-3">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-primary">{en ? "Your question" : "မေးထားသော မေးခွန်း"}</p>
          <p className="text-sm font-medium">{askedQuestion}</p>
        </div>}
        {busy && <p className="animate-pulse text-sm text-muted-foreground">{en ? "Preparing an answer..." : "အဖြေပြင်ဆင်နေပါတယ်..."}</p>}
        {answer && <div className="rounded-xl border border-primary/20 bg-primary/[.04] p-4 text-sm leading-7">
          <p className="mb-2 text-xs font-bold text-primary">{en ? "AI ANSWER" : "AI အဖြေ"}</p>
          <p className="whitespace-pre-wrap">{answer}</p>
          <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary" onClick={() => { setAnswer(""); setAskedQuestion(""); setHistory([]); }}>
            <RotateCcw className="h-3.5 w-3.5" />{en ? "Start a new question" : "မေးခွန်းအသစ် စတင်ရန်"}
          </button>
        </div>}
        {error && <div role="alert" className="rounded-lg border border-red-500/30 p-3 text-sm text-red-400">{error}</div>}

        <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="space-y-2">
          <label htmlFor="help-question" className="text-sm font-medium">{en ? "Your question" : "မေးလိုတဲ့အကြောင်းအရာ"}</label>
          <textarea id="help-question" className="field min-h-24" maxLength={1200} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={en ? "Example: How do I save a content package?" : "ဥပမာ - Content Package ကို ဘယ်လိုသိမ်းဆည်းရမလဲ။"} />
          <button type="submit" disabled={busy || !question.trim()} className="btn btn-primary"><Send className="h-4 w-4" />{busy ? (en ? "Thinking..." : "စဉ်းစားနေပါတယ်...") : (en ? "Ask AI" : "AI ကို မေးရန်")}</button>
        </form>
        <p className="text-xs leading-5 text-muted-foreground">{en ? "Do not enter passwords, verification codes, or sensitive account information. AI answers may need verification." : "Password၊ Verification Code နဲ့ ကိုယ်ရေးကိုယ်တာ လျှို့ဝှက်အချက်အလက်များ မထည့်ပါနဲ့။ AI အဖြေတွေကို လိုအပ်ပါက တရားဝင်ရင်းမြစ်နဲ့ ထပ်စစ်ပါ။"}</p>
      </section>
    </div>
  );
}
