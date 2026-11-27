import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { askEditing } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { DemoNotice, PageHeader, Result, RunButton, seo } from "@/components/app/ui";

export const Route = createFileRoute("/editing")({
  head: () => seo("တည်းဖြတ်ရေး အကူ", "ဂိမ်းဗီဒီယို တည်းဖြတ်ခြင်းဆိုင်ရာ မေးခွန်းများ မေးပါ"),
  component: Page,
});

const quick = ["Hook ကောင်းကောင်း ဘယ်လိုလုပ်မလဲ?", "16:9 ဗီဒီယိုကို TikTok မှာ ဘယ်လိုတင်မလဲ?", "Transition ဘယ်လိုသုံးရမလဲ?"];

function Page() {
  const [q, setQ] = useState("");
  const t = useTask(askEditing);
  return (
    <div>
      <PageHeader title="တည်းဖြတ်ရေး အကူ" desc="ဗီဒီယို တည်းဖြတ်ရာမှာ သိချင်တာ မေးပါ။" />
      <DemoNotice />
      <div className="mb-3 flex flex-wrap gap-2">{quick.map((x) => <button key={x} className="btn btn-ghost text-xs" onClick={() => setQ(x)}>{x}</button>)}</div>
      <div className="panel mb-5 space-y-3">
        <textarea className="field" rows={3} placeholder="မေးခွန်း ရေးပါ..." value={q} onChange={(e) => setQ(e.target.value)} />
        <RunButton status={t.status} label="မေးရန်" onClick={() => t.run(q)} />
      </div>
      <Result status={t.status} error={t.error} empty="အဖြေ မရှိသေးပါ။"><div className="panel text-sm">{t.data}</div></Result>
    </div>
  );
}
