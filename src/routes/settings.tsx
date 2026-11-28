import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { integrations } from "@/lib/services";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/settings")({
  head: () => seo("ဆက်တင်", "ဘာသာစကား၊ ဗီဒီယိုပုံစံ နှင့် ချိတ်ဆက်မှု ဆက်တင်များ"),
  component: Page,
});

function Page() {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); await new Promise((r) => setTimeout(r, 700)); setSaving(false);
    toast.success("ဆက်တင် သိမ်းပြီးပါပြီ");
  };
  const rows = [
    { l: "AI စာသား (အိုင်ဒီယာ၊ Caption၊ အကြံ)", on: integrations.aiText },
    { l: "AI ဗီဒီယို ခွဲခြမ်းစိတ်ဖြာမှု", on: integrations.aiAnalysis },
    { l: "TikTok API (ခွင့်ပြုချက်ရ)", on: integrations.tiktokApi },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="ဆက်တင်" desc="အခြေခံ ဆက်တင်များနှင့် ချိတ်ဆက်မှု အခြေအနေ။" />
      <div className="panel space-y-3">
        <label className="block text-sm">ချန်နယ် အမည်<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="ဥပမာ - MM Gamer" /></label>
        <label className="block text-sm">ဘာသာစကား<select className="field mt-1"><option>မြန်မာ</option><option>English</option></select></label>
        <div className="text-sm">ဗီဒီယို ပုံစံ: <b className="text-primary">16:9 Landscape</b> <span className="text-muted-foreground">(ပုံသေ — 9:16 သို့ မပြောင်းပါ)</span></div>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <><Loader2 className="h-4 w-4 animate-spin" />သိမ်းနေသည်...</> : "သိမ်းရန်"}</button>
      </div>
      <div className="panel">
        <h2 className="mb-3 font-semibold">ချိတ်ဆက်မှုများ</h2>
        {rows.map((r) => (
          <div key={r.l} className="flex items-center justify-between border-b border-border py-2 text-sm last:border-0">
            <span>{r.l}</span>
            <span className={r.on ? "text-success" : "text-muted-foreground"}>{r.on ? "ချိတ်ဆက်ပြီး" : "မချိတ်ဆက်ရသေး"}</span>
          </div>
        ))}
        <button className="btn btn-ghost mt-3" disabled>ချိတ်ဆက်ရန် (မကြာမီ)</button>
      </div>
    </div>
  );
}
