import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { generateIdeas } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { DemoNotice, PageHeader, Result, RunButton, seo } from "@/components/app/ui";

export const Route = createFileRoute("/ideas")({
  head: () => seo("Gaming Content အိုင်ဒီယာ", "သင့်ဂိမ်းအတွက် TikTok ဗီဒီယို အိုင်ဒီယာများ ရယူပါ"),
  component: Page,
});

function Page() {
  const [game, setGame] = useState("");
  const t = useTask(generateIdeas);
  return (
    <div>
      <PageHeader title="Gaming Content အိုင်ဒီယာ" desc="ကစားနေတဲ့ ဂိမ်းအမည် ရေးပြီး ဗီဒီယို အိုင်ဒီယာ ယူပါ။" />
      <DemoNotice />
      <div className="panel mb-5 flex flex-col gap-3 sm:flex-row">
        <input className="field" placeholder="ဥပမာ - Mobile Legends" value={game} onChange={(e) => setGame(e.target.value)} />
        <RunButton status={t.status} label="အိုင်ဒီယာ ယူရန်" onClick={() => t.run(game)} />
      </div>
      <Result status={t.status} error={t.error} empty="အိုင်ဒီယာ မရှိသေးပါ။ ဂိမ်းအမည် ထည့်ပါ။">
        <div className="grid gap-3 md:grid-cols-2">{t.data?.map((i) => <div key={i} className="panel text-sm">💡 {i}</div>)}</div>
      </Result>
    </div>
  );
}
