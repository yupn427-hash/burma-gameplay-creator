import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { reviewFinalVideo } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { PageHeader, Result, RunButton, Steps, VideoUpload, seo } from "@/components/app/ui";

export const Route = createFileRoute("/review")({
  head: () => seo("ပြီးဆုံးဗီဒီယို စစ်ဆေး", "တည်းဖြတ်ပြီး ဗီဒီယို၏ Hook၊ Pacing၊ အသံ နှင့် တင်ရန် အဆင်သင့်ဖြစ်မှုကို စစ်ဆေးပါ"),
  component: Page,
});

const verdicts = {
  ready: { t: "✅ တင်ရန် အဆင်သင့်", c: "border-success/50 bg-success/10 text-success" },
  minor: { t: "⚠️ အနည်းငယ် ပြင်ပြီးမှ တင်ပါ", c: "border-warning/50 bg-warning/10 text-warning" },
  major: { t: "❌ အဓိက ပြင်ဆင်ရန် လိုသည်", c: "border-destructive/50 bg-destructive/10 text-destructive" },
};

function Page() {
  const [file, setFile] = useState<File | null>(null);
  const t = useTask(reviewFinalVideo);
  return (
    <div>
      <PageHeader title="ပြီးဆုံးဗီဒီယို စစ်ဆေး" desc="တည်းဖြတ်ပြီးသား ဗီဒီယိုကို တင်ပြီး မတင်ခင် အရည်အသွေး စစ်ဆေးပါ။" />
      <div className="mb-5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">Gemini AI က တည်းဖြတ်ပြီးဗီဒီယိုကို ကြည့်ရှုပြီး အရည်အသွေးအကြံပြုချက်များ ပေးပါမည်။</div>
      <Steps items={["ပြီးဆုံးဗီဒီယို တင်ပါ", "စစ်ဆေးရန် နှိပ်ပါ", "အကြံပြုချက်အတိုင်း ပြင်ပါ"]} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <VideoUpload file={file} onChange={(f) => { setFile(f); t.reset(); }} />
          <RunButton status={t.status} label="ဗီဒီယို စစ်ဆေးရန်" onClick={() => t.run(file)} />
        </div>
        <Result status={t.status} error={t.error} empty="စစ်ဆေးမှု ရလဒ် မရှိသေးပါ။">
          {t.data && (
            <>
              <div className={`rounded-xl border p-4 font-semibold ${verdicts[t.data.verdict].c}`}>{verdicts[t.data.verdict].t}</div>
              <div className="panel">
                <h3 className="mb-2 font-semibold">ဦးစားပေး ပြင်ဆင်ရန်</h3>
                <ol className="list-decimal space-y-1 pl-5 text-sm">{t.data.priorities.map((p) => <li key={p}>{p}</li>)}</ol>
                <p className="mt-3 text-sm text-warning">ကြည့်သူ ထွက်နိုင်ခြေ: {t.data.retention}</p>
              </div>
              <div className="panel space-y-3">
                {t.data.items.map((i) => (
                  <div key={i.area} className="border-b border-border pb-2 last:border-0">
                    <div className="flex justify-between text-sm font-semibold"><span>{i.area}</span><span className={i.score >= 8 ? "text-success" : i.score >= 6 ? "text-warning" : "text-destructive"}>{i.score}/10</span></div>
                    <p className="text-sm text-muted-foreground">{i.note}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </Result>
      </div>
    </div>
  );
}
