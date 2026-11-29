import { useId, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, HelpCircle, X } from "lucide-react";

const guides: Record<string, { title: string; steps: string[] }> = {
  "/ideas": { title: "Smart Content Studio", steps: ["ဂိမ်းအမည်နဲ့ ဗီဒီယိုအကြောင်းအရာကို ဖြည့်ပါ။", "TikTok၊ Facebook Reels သို့မဟုတ် နှစ်မျိုးလုံးကို ရွေးပါ။", "ကြာချိန်နဲ့ Content လေသံ သတ်မှတ်ပြီး Generate လုပ်ပါ။", "ရလဒ်ထဲက Script၊ Caption၊ Hashtag ကို ကူးယူ၊ သိမ်းဆည်းနိုင်ပါတယ်။"] },
  "/encyclopedia": { title: "Hero Encyclopedia", steps: ["ဂိမ်းအမည်ကို အရင်ဖြည့်ပါ။", "ရှာလိုတဲ့ Hero / Character အမည် ထည့်ပါ။", "Search လုပ်ပြီး Skills၊ Role၊ Build နဲ့ Counter တွေကို ဖတ်ပါ။", "Patch ပြောင်းလဲမှုရှိနိုင်လို့ ရင်းမြစ်နဲ့ ထပ်စစ်ပါ။"] },
  "/editing": { title: "Editing Assistant", steps: ["အသုံးပြုမယ့် Editing App နဲ့ Platform ကို ရွေးပါ။", "Video Style၊ မူရင်းအချိုးနဲ့ ကြာချိန် သတ်မှတ်ပါ။", "မေးခွန်းရေးပါ သို့မဟုတ် Quick Start ကိုနှိပ်ပါ။", "ရလာတဲ့ Timeline / Hook အကြံပြုချက်ကို ပြန်စစ်ပြီး သိမ်းနိုင်ပါတယ်။"] },
  "/tiktok-analyzer": { title: "TikTok Creator Hub", steps: ["Manual Audit အတွက် ကိုယ်သိထားတဲ့ Analytics ကို ဖြည့်နိုင်ပါတယ်။", "သို့မဟုတ် Settings မှတစ်ဆင့် ကိုယ့်အကောင့်ကို တရားဝင်ချိတ်ဆက်ပါ။", "Password ကို ဒီ Website မှာ မထည့်ပါနဲ့။", "သုံးသပ်ချက်နဲ့ Growth Plan ကို ကြည့်ပြီး လိုအပ်ရင် သိမ်းပါ။"] },
  "/planner": { title: "Content Planner", steps: ["တင်မယ့်နေ့နဲ့ အချိန်ကို သတ်မှတ်ပါ။", "Content ခေါင်းစဉ်နဲ့ Platform ကို ထည့်ပါ။", "တင်ပြီးပါက အခြေအနေကို Done အဖြစ် ပြောင်းပါ။", "အစီအစဉ်တွေကို ဒီ Browser ရဲ့ Local Storage မှာ သိမ်းထားပါတယ်။"] },
  "/saved": { title: "Saved Results", steps: ["အကောင့်ဝင်ထားမှ သိမ်းဆည်းထားတဲ့ AI ရလဒ်တွေကို ရယူနိုင်ပါတယ်။", "လိုချင်တဲ့ ရလဒ်ကို ရှာဖွေပြီး ဖတ်ပါ။", "လိုအပ်တဲ့စာသားကို ကူးယူပြီး ကိုယ့် Content နဲ့ ကိုက်ညီအောင် ပြင်ဆင်ပါ။"] },
  "/settings": { title: "Settings", steps: ["ဘာသာစကား၊ Theme နဲ့ Accent အရောင်ကို ရွေးပါ။", "Appearance အောက်မှာ Background နဲ့ Motion ကို ပြင်ဆင်ပါ။", "Save Changes ကိုနှိပ်ပြီး ပြောင်းလဲမှုတွေ သိမ်းပါ။"] },
  "/about": { title: "About", steps: ["ဒီစာမျက်နှာမှာ Website လုပ်ဆောင်ချက်တွေကို ဖတ်နိုင်ပါတယ်။", "AI အဖြေတွေကို အကြံပြုချက်အဖြစ်သာ သုံးပြီး အရေးကြီးတဲ့အချက်တွေကို ထပ်စစ်ပါ။"] },
};
function MiniMascot() {
  const id = useId().replace(/:/g, "");
  return <svg viewBox="0 0 100 100" className="h-14 w-14" role="img" aria-label="Creator guide mascot">
    <defs><linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#61dcff"/><stop offset=".55" stopColor="#7286ff"/><stop offset="1" stopColor="#ae75ff"/></linearGradient></defs>
    <g className="mascot-float"><path d="M25 29 18 13l19 10M75 29l7-16-19 10" fill="#8292ff" stroke="#c4d3ff" strokeWidth="3" strokeLinecap="round"/><rect x="20" y="22" width="60" height="57" rx="21" fill={`url(#${id}-body)`} stroke="#d1ddff" strokeWidth="2"/><rect x="29" y="35" width="42" height="21" rx="10" fill="#101b42"/><ellipse cx="41" cy="45" rx="3.5" ry="5" fill="#8ff5ff" className="mascot-eye"/><ellipse cx="59" cy="45" rx="3.5" ry="5" fill="#d4a7ff" className="mascot-eye mascot-eye-delay"/><path d="M44 52q6 5 12 0" fill="none" stroke="#9af0ff" strokeWidth="2" strokeLinecap="round"/><path d="M21 63 11 71m68-8 10 8" stroke="#93a8ff" strokeWidth="8" strokeLinecap="round"/><path d="M37 78v8m26-8v8" stroke="#7185ff" strokeWidth="9" strokeLinecap="round"/></g>
  </svg>;
}
export function CreatorGuide() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  if (path === "/" || path === "/contact") return null;
  const guide = guides[path] ?? { title: "Creator Guide", steps: ["ဒီစာမျက်နှာရဲ့ အဓိကလုပ်ဆောင်ချက်ကို စမ်းသုံးကြည့်ပါ။", "မေးခွန်းရှိရင် Contact Us မှာ AI အကူအညီ ရယူနိုင်ပါတယ်။"] };
  return <>
    <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Open page guide" aria-expanded={open} className="mascot-corner fixed bottom-5 right-5 z-40 grid h-[76px] w-[76px] place-items-center rounded-full border border-violet-300/30 bg-slate-950/90 shadow-[0_10px_35px_rgba(90,90,255,.3)] transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"><MiniMascot/></button>
    {open && <section className="mascot-hint fixed bottom-24 right-5 z-40 w-[min(340px,calc(100vw-2.5rem))] rounded-2xl border border-violet-300/25 bg-slate-950/95 p-4 text-sm text-white shadow-2xl">
      <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><MiniMascot/><div><p className="font-bold">Creator Guide</p><p className="text-xs text-slate-400">{guide.title}</p></div></div><button type="button" onClick={() => setOpen(false)} aria-label="Close guide" className="rounded-lg p-1 text-slate-300 hover:bg-white/10"><X className="h-4 w-4"/></button></div>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-5 text-slate-200">{guide.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
      <Link to="/contact" onClick={() => setOpen(false)} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-cyan-300/10 px-3 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-300/20"><HelpCircle className="h-4 w-4"/> AI အကူအညီနဲ့ FAQ <ArrowUpRight className="h-3.5 w-3.5"/></Link>
    </section>}
  </>;
}
