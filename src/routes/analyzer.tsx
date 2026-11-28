import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { analyzeGameplay } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { PageHeader, Result, RunButton, Steps, VideoUpload, seo } from "@/components/app/ui";

export const Route = createFileRoute("/analyzer")({
  head: () => seo("ဂိမ်းဗီဒီယို ခွဲခြမ်းစိတ်ဖြာ", "16:9 ဂိမ်းဗီဒီယိုကို တင်ပြီး အရည်အသွေး ခွဲခြမ်းစိတ်ဖြာပါ"),
  component: Page,
});

function Page() {
  const [file, setFile] = useState<File | null>(null);
  const t = useTask(analyzeGameplay);
  return (
    <div>
      <PageHeader title="ဂိမ်းဗီဒီယို ခွဲခြမ်းစိတ်ဖြာ" desc="ဂိမ်းကစားထားသော ဗီဒီယိုကို တင်ပြီး အားသာချက်/အားနည်းချက်များ ကြည့်ပါ။" />
      <div className="mb-5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">Gemini AI က တင်ထားသော ဗီဒီယိုကို တိုက်ရိုက်ခွဲခြမ်းစိတ်ဖြာပေးပါမည်။</div>
      <Steps items={["ဗီဒီယို တင်ပါ", "ခွဲခြမ်းရန် နှိပ်ပါ", "ရလဒ် ဖတ်ပါ"]} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <VideoUpload file={file} onChange={(f) => { setFile(f); t.reset(); }} />
          <RunButton status={t.status} label="ခွဲခြမ်းစိတ်ဖြာရန်" onClick={() => t.run(file)} />
        </div>
        <Result status={t.status} error={t.error} empty="ဗီဒီယို တင်ပြီး ခွဲခြမ်းရန် နှိပ်ပါ။ ရလဒ် ဤနေရာတွင် ပေါ်ပါမည်။">
          {t.data && (
            <div className="panel space-y-4">
              <p className="text-sm">ဂိမ်း: <b>{t.data.game}</b> • ကြာချိန်: <b>{t.data.duration}</b></p>
              {t.data.scores.map((s) => (
                <div key={s.label}>
                  <div className="flex justify-between text-sm"><span>{s.label}</span><span className="text-primary">{s.value}%</span></div>
                  <div className="h-2 rounded-full bg-secondary"><div className="h-2 rounded-full bg-primary" style={{ width: `${s.value}%` }} /></div>
                </div>
              ))}
              <ul className="list-disc space-y-1 pl-5 text-sm">{t.data.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}
        </Result>
      </div>
    </div>
  );
}
