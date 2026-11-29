import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { DemoNotice, PageHeader, seo } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export const Route = createFileRoute("/planner")({
  head: () => seo("နေ့စဉ် တင်ရန် အစီအစဉ်", "TikTok ဗီဒီယို တင်ရန် နေ့စဉ် အစီအစဉ် ဆွဲပါ"),
  component: Page,
});

type Post = { id: number; day: string; time: string; title: string; done: boolean; platform?: string; details?: string };
const days = ["တနင်္လာ", "အင်္ဂါ", "ဗုဒ္ဓဟူး", "ကြာသပတေး", "သောကြာ", "စနေ", "တနင်္ဂနွေ"];
const sample: Post[] = [
  { id: 1, day: "တနင်္လာ", time: "19:00", title: "PUBG squad wipe highlight", done: true },
  { id: 2, day: "ဗုဒ္ဓဟူး", time: "20:00", title: "MLBB tips ၃ ခု", done: false },
  { id: 3, day: "သောကြာ", time: "21:00", title: "Fail compilation", done: false },
];

function Page() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [form, setForm] = useState({ day: days[0]!, time: "19:00", title: "" });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setLanguage(getCreatorPreferences().language);
    const s = localStorage.getItem("planner");
    setPosts(s ? JSON.parse(s) : sample);
  }, []);
  const save = (p: Post[]) => { setPosts(p); localStorage.setItem("planner", JSON.stringify(p)); };
  const dayLabels = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const displayDay = (day: string) => language === "en" ? dayLabels[days.indexOf(day)] ?? day : day;
  const add = () => {
    if (!form.title.trim()) { setErr(language === "en" ? "Enter a video title." : "ဗီဒီယို ခေါင်းစဉ် ရေးပါ"); return; }
    setErr(null); save([...posts, { ...form, id: Date.now(), done: false }]); setForm({ ...form, title: "" });
    toast.success(language === "en" ? "Plan added." : "အစီအစဉ် ထည့်ပြီးပါပြီ");
  };
  return (
    <div>
      <PageHeader title="နေ့စဉ် တင်ရန် အစီအစဉ်" desc="ဘယ်နေ့ ဘယ်အချိန် ဘာတင်မလဲ ကြိုတင် စီစဉ်ပါ။" />
      <DemoNotice>{language === "en" ? "Plans are saved only in this browser. They are not automatically published to TikTok or Facebook Reels." : "အစီအစဉ်များကို ဤ browser တွင်သာ သိမ်းထားပါသည်။ TikTok သို့မဟုတ် Facebook Reels သို့ အလိုအလျောက် မတင်ပါ။"}</DemoNotice>
      <div className="panel mb-5 grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
        <select className="field" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })}>{days.map((d) => <option key={d} value={d}>{displayDay(d)}</option>)}</select>
        <input type="time" className="field" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
        <input className="field" placeholder={language === "en" ? "Video title" : "ဗီဒီယို ခေါင်းစဉ်"} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <button className="btn btn-primary" onClick={add}>{language === "en" ? "Add" : "ထည့်ရန်"}</button>
        {err && <p className="text-sm text-destructive sm:col-span-4">{err}</p>}
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {days.map((d) => {
          const list = posts.filter((p) => p.day === d).sort((a, b) => a.time.localeCompare(b.time));
          return (
            <div key={d} className="panel">
              <h3 className="mb-2 font-semibold text-primary">{displayDay(d)}</h3>
              {list.length === 0 ? <p className="text-xs text-muted-foreground">{language === "en" ? "No plans yet" : "အစီအစဉ် မရှိပါ"}</p> : list.map((p) => (
                <div key={p.id} className="mb-2 flex items-center gap-2 rounded-lg bg-secondary px-2 py-1.5 text-sm">
                  <input type="checkbox" checked={p.done} onChange={() => save(posts.map((x) => x.id === p.id ? { ...x, done: !x.done } : x))} aria-label={language === "en" ? "Completed" : "ပြီးပြီ"} />
                  <span className={`flex-1 ${p.done ? "text-muted-foreground line-through" : ""}`}><span className="block">{p.time} • {p.title}</span>{p.platform && <span className="block text-[10px] text-primary">{p.platform === "both" ? "TikTok + Facebook Reels" : p.platform === "tiktok" ? "TikTok" : "Facebook Reels"}</span>}{p.details && <span className="mt-1 block whitespace-pre-wrap text-[11px] leading-5 text-muted-foreground">{p.details}</span>}</span>
                  <button aria-label={language === "en" ? "Delete" : "ဖျက်ရန်"} onClick={() => save(posts.filter((x) => x.id !== p.id))}><Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" /></button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
