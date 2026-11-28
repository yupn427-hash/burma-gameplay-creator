import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Trash2, Play } from "lucide-react";
import { saveHighlights } from "@/lib/services";
import { DemoNotice, PageHeader, Steps, VideoUpload, seo } from "@/components/app/ui";

export const Route = createFileRoute("/manual-highlights")({
  head: () => seo("Highlight ကိုယ်တိုင်ရွေး", "ဗီဒီယိုကြည့်ရင်း Highlight အစ/အဆုံး အချိန်ကို ကိုယ်တိုင် မှတ်ပါ"),
  component: Page,
});

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
type Clip = { start: number; end: number; label: string };

function Page() {
  const [file, setFile] = useState<File | null>(null);
  const v = useRef<HTMLVideoElement>(null);
  const [start, setStart] = useState<number | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const now = () => v.current?.currentTime ?? 0;
  const markEnd = () => {
    if (start === null) { setErr("အစ အချိန်ကို အရင် မှတ်ပါ"); return; }
    const end = now();
    if (end <= start) { setErr("အဆုံးအချိန်သည် အစအချိန်ထက် နောက်ကျရပါမည်"); return; }
    setErr(null); setClips((c) => [...c, { start, end, label: `Highlight ${c.length + 1}` }]); setStart(null);
    toast.success("Highlight ထည့်ပြီးပါပြီ");
  };
  return (
    <div>
      <PageHeader title="Highlight ကိုယ်တိုင်ရွေး" desc="ဗီဒီယိုကို ဖွင့်ကြည့်ပြီး ကြိုက်တဲ့နေရာမှာ 'အစ' နှင့် 'အဆုံး' ခလုတ်ကို နှိပ်ပါ။" />
      <DemoNotice>အချိန်မှတ်များကို "အကောင့်ထဲ သိမ်းရန်" နှိပ်မှ သင့်အကောင့်တွင် သိမ်းပါမည်။ ဗီဒီယို ဖြတ်တောက်ခြင်း မပြုလုပ်သေးပါ။</DemoNotice>
      <Steps items={["ဗီဒီယို တင်ပါ", "အစ / အဆုံး မှတ်ပါ", "စာရင်း စစ်ပါ"]} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <VideoUpload file={file} onChange={(f) => { setFile(f); setClips([]); setStart(null); }} videoRef={v} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost" disabled={!file} onClick={() => { setStart(now()); setErr(null); }}>▶ အစ မှတ်ရန်</button>
            <button className="btn btn-primary" disabled={!file} onClick={markEnd}>■ အဆုံး မှတ်ရန်</button>
          </div>
          {!file && <p className="text-sm text-muted-foreground">ခလုတ်များ သုံးရန် ဗီဒီယို အရင်တင်ပါ။</p>}
          {start !== null && <p className="text-sm text-warning">အစ: {fmt(start)} — အဆုံးနေရာ ရောက်ရင် "အဆုံး မှတ်ရန်" နှိပ်ပါ</p>}
          {err && <p className="text-sm text-destructive">{err}</p>}
        </div>
        <div className="panel">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Highlight စာရင်း ({clips.length})</h2>
            <button className="btn btn-primary" disabled={!clips.length || saving} onClick={async () => {
              setSaving(true);
              try { const n = await saveHighlights(clips); toast.success(`Highlight ${n} ခု အကောင့်ထဲ သိမ်းပြီးပါပြီ`); }
              catch (e) { toast.error(e instanceof Error ? e.message : "သိမ်း၍ မရပါ"); }
              finally { setSaving(false); }
            }}>{saving ? "သိမ်းနေသည်..." : "အကောင့်ထဲ သိမ်းရန်"}</button>
          </div>
          {clips.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Highlight မရှိသေးပါ</p> : (
            <ul className="space-y-2">
              {clips.map((c, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
                  <input className="field flex-1 py-1" value={c.label} onChange={(e) => setClips((cs) => cs.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                  <span className="whitespace-nowrap text-primary">{fmt(c.start)}–{fmt(c.end)}</span>
                  <button aria-label="ကြည့်ရန်" className="btn btn-ghost p-1.5" onClick={() => { if (v.current) { v.current.currentTime = c.start; v.current.play(); } }}><Play className="h-4 w-4" /></button>
                  <button aria-label="ဖျက်ရန်" className="btn btn-ghost p-1.5" onClick={() => setClips((cs) => cs.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
