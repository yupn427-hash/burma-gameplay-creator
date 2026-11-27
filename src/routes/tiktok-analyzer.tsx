import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { PlugZap } from "lucide-react";
import { analyzeTikTok, integrations, type TikTokStats } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { DemoNotice, PageHeader, Result, RunButton, seo } from "@/components/app/ui";

export const Route = createFileRoute("/tiktok-analyzer")({
  head: () => seo("TikTok အကောင့် စစ်ဆေး", "TikTok username နှင့် စာရင်းအင်းများ ထည့်၍ အကောင့်ကို စစ်ဆေးပါ"),
  component: Page,
});

const fields: { k: keyof TikTokStats; l: string }[] = [
  { k: "followers", l: "Followers" }, { k: "avgViews", l: "ပျမ်းမျှ Views" }, { k: "avgLikes", l: "ပျမ်းမျှ Likes" },
  { k: "posts", l: "စုစုပေါင်း ပို့စ်" }, { k: "avgWatch", l: "ပျမ်းမျှ ကြည့်ချိန် (%)" },
];

function Page() {
  const [handle, setHandle] = useState("");
  const [s, setS] = useState<TikTokStats>({ followers: 0, avgViews: 0, avgLikes: 0, posts: 0, avgWatch: 0 });
  const t = useTask(analyzeTikTok);
  return (
    <div>
      <PageHeader title="TikTok အကောင့် စစ်ဆေး" desc="Username ထည့်ပြီး TikTok Studio ထဲက ကိန်းဂဏန်းများကို ကိုယ်တိုင် ရိုက်ထည့်ပါ။" />
      <div className="panel mb-5 flex items-start gap-3">
        <PlugZap className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="text-sm">
          <p className="font-semibold">TikTok API: {integrations.tiktokApi ? <span className="text-success">ချိတ်ဆက်ပြီး</span> : <span className="text-muted-foreground">မချိတ်ဆက်ရသေးပါ</span>}</p>
          <p className="text-muted-foreground">တိုက်ရိုက် အကောင့်ဒေတာ မရယူနိုင်သေးပါ။ ခွင့်ပြုချက်ရ API ကို နောက်ပိုင်း <Link to="/settings" className="text-accent underline">ဆက်တင်</Link> တွင် ချိတ်ဆက်နိုင်ပါမည်။</p>
        </div>
      </div>
      <DemoNotice>ရလဒ်များကို သင်ထည့်သော ကိန်းဂဏန်းများဖြင့်သာ တွက်ချက်ပါသည်။</DemoNotice>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="panel space-y-3">
          <label className="block text-sm">TikTok Username သို့မဟုတ် Profile URL
            <input className="field mt-1" placeholder="@mygamer သို့မဟုတ် https://www.tiktok.com/@mygamer" value={handle} onChange={(e) => setHandle(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            {fields.map((f) => (
              <label key={f.k} className="block text-sm">{f.l}
                <input type="number" min={0} className="field mt-1" value={s[f.k] || ""} onChange={(e) => setS({ ...s, [f.k]: Number(e.target.value) })} />
              </label>
            ))}
          </div>
          <RunButton status={t.status} label="စစ်ဆေးရန်" onClick={() => t.run(handle, s)} />
        </div>
        <Result status={t.status} error={t.error} empty="ကိန်းဂဏန်းများ ထည့်ပြီး စစ်ဆေးပါ။">
          {t.data && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="panel"><p className="text-xs text-muted-foreground">Engagement Rate</p><p className="font-display text-2xl font-bold text-primary">{t.data.engagement}%</p></div>
                <div className="panel"><p className="text-xs text-muted-foreground">Views / Followers</p><p className="font-display text-2xl font-bold text-accent">{t.data.reach}%</p></div>
              </div>
              <ul className="panel list-disc space-y-1 pl-8 text-sm">{t.data.tips.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
        </Result>
      </div>
    </div>
  );
}
