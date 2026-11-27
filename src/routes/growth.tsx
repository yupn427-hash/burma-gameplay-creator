import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { growthAdvice } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { DemoNotice, PageHeader, Result, RunButton, seo } from "@/components/app/ui";

export const Route = createFileRoute("/growth")({
  head: () => seo("TikTok တိုးတက်ရေး အကြံပေး", "Followers နှင့် Views တိုးရန် အကြံပြုချက်များ"),
  component: Page,
});

const goals = ["Followers တိုးရန်", "Views တိုးရန်", "Engagement တိုးရန်", "LIVE ကြည့်သူ တိုးရန်"];

function Page() {
  const [goal, setGoal] = useState("");
  const t = useTask(growthAdvice);
  return (
    <div>
      <PageHeader title="TikTok တိုးတက်ရေး အကြံပေး" desc="သင့်ပန်းတိုင် ရွေးပြီး အကြံပြုချက် ယူပါ။" />
      <DemoNotice />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {goals.map((g) => <button key={g} onClick={() => setGoal(g)} className={`btn ${goal === g ? "btn-primary" : "btn-ghost"}`}>{g}</button>)}
      </div>
      <div className="mb-5"><RunButton status={t.status} label="အကြံပြုချက် ယူရန်" onClick={() => t.run(goal)} /></div>
      <Result status={t.status} error={t.error} empty="ပန်းတိုင် တစ်ခု ရွေးပါ။">
        <ol className="space-y-2">{t.data?.map((x, i) => <li key={x} className="panel flex gap-3 text-sm"><span className="font-display font-bold text-primary">{i + 1}</span>{x}</li>)}</ol>
      </Result>
    </div>
  );
}
