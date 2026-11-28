import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PlugZap } from "lucide-react";
import { analyzeTikTok, type TikTokStats } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { BilingualText, LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/tiktok-analyzer")({
  head: () => seo("TikTok အကောင့် စစ်ဆေး", "TikTok စာရင်းအင်းများကို Gemini AI ဖြင့် ခွဲခြမ်းစိတ်ဖြာပါ"),
  component: Page,
});

const fields: { k: keyof TikTokStats; l: string }[] = [
  { k: "followers", l: "Followers" }, { k: "avgViews", l: "ပျမ်းမျှ Views" }, { k: "avgLikes", l: "ပျမ်းမျှ Likes" },
  { k: "posts", l: "စုစုပေါင်း ပို့စ်" }, { k: "avgWatch", l: "ပျမ်းမျှ ကြည့်ချိန် (%)" },
];

function Page() {
  const [handle, setHandle] = useState("");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [s, setS] = useState<TikTokStats>({ followers: 0, avgViews: 0, avgLikes: 0, posts: 0, avgWatch: 0 });
  const t = useTask(analyzeTikTok);
  return (
    <div>
      <PageHeader title="TikTok အကောင့် စစ်ဆေး" desc="TikTok Studio မှ စာရင်းအင်းများ ထည့်ပြီး Gemini AI ဖြင့် အသေးစိတ် ခွဲခြမ်းစိတ်ဖြာပါ။" />
      <div className="panel mb-5 flex items-start gap-3">
        <PlugZap className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="text-sm">
          <p className="font-semibold">Gemini AI Analysis: <span className="text-success">အသုံးပြုနိုင်သည်</span></p>
          <p className="text-muted-foreground">TikTok ကိန်းဂဏန်းများကို ကိုယ်တိုင်ထည့်ပါ။ Gemini က ရလဒ်များကို ခွဲခြမ်းစိတ်ဖြာပေးမည်။ TikTok အကောင့်မှ ဒေတာကို အလိုအလျောက် မဖတ်ယူပါ။</p>
        </div>
      </div>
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
              <div className="space-y-3"><LanguageSwitch value={language} onChange={setLanguage} />{t.data.tips.map((x, index) => <div key={index} className="panel flex gap-3 text-sm leading-7"><span className="font-display font-bold text-primary">{index + 1}</span><BilingualText value={x} language={language} /></div>)}</div>
            </>
          )}
        </Result>
      </div>
    </div>
  );
}
