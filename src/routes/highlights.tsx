import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { findHighlights, saveHighlights } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { PageHeader, Result, RunButton, Steps, VideoUpload, seo } from "@/components/app/ui";

export const Route = createFileRoute("/highlights")({
  head: () => seo("Highlight အလိုအလျောက်ရှာ", "ဂိမ်းဗီဒီယိုမှ အကောင်းဆုံး အခန်းများကို 16:9 ပုံစံဖြင့် ရှာဖွေပါ"),
  component: Page,
});

function Page() {
  const [file, setFile] = useState<File | null>(null);
  const t = useTask(findHighlights);
  return (
    <div>
      <PageHeader title="Highlight အလိုအလျောက်ရှာ" desc="ဗီဒီယိုထဲက စိတ်လှုပ်ရှားစရာ အခန်းများကို အချိန်မှတ်ဖြင့် အကြံပြုပေးပါမည်။" />
      <div className="mb-5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">Gemini AI က ဗီဒီယိုထဲတွင် တကယ်ပါဝင်သော Highlight အချိန်များကို ရှာဖွေပေးပါမည်။</div>
      <Steps items={["ဗီဒီယို တင်ပါ", "Highlight ရှာရန် နှိပ်ပါ", "သိမ်းဆည်းပါ"]} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <VideoUpload file={file} onChange={(f) => { setFile(f); t.reset(); }} />
          <RunButton status={t.status} label="Highlight ရှာရန်" onClick={() => t.run(file)} />
        </div>
        <Result status={t.status} error={t.error} empty="Highlight မရှိသေးပါ။ ဗီဒီယို တင်ပြီး ရှာဖွေပါ။">
          {t.data?.map((h) => (
            <div key={h.start} className="panel flex items-center gap-4">
              <div className="grid aspect-video w-28 shrink-0 place-items-center rounded-lg bg-secondary text-xs text-primary">16:9</div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{h.title}</p>
                <p className="text-sm text-muted-foreground">{h.start} – {h.end} • ရမှတ် {h.score}</p>
              </div>
              <button className="btn btn-ghost text-xs" onClick={async () => {
                try {
                  const toSeconds = (time: string) => time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
                  await saveHighlights([{ start: toSeconds(h.start), end: toSeconds(h.end), label: h.title }]);
                  toast.success("Highlight သိမ်းပြီးပါပြီ");
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "သိမ်း၍ မရပါ");
                }
              }}>သိမ်းရန်</button>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Highlight အားလုံး မူလ 16:9 ဘောင်အတိုင်း ထိန်းထားပါသည်။</p>
        </Result>
      </div>
    </div>
  );
}
