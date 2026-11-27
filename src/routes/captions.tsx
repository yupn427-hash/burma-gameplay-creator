import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { generateCaption } from "@/lib/services";
import { useTask } from "@/lib/use-task";
import { DemoNotice, PageHeader, Result, RunButton, seo } from "@/components/app/ui";

export const Route = createFileRoute("/captions")({
  head: () => seo("မြန်မာ Caption နှင့် Hashtag", "ဂိမ်းဗီဒီယိုအတွက် မြန်မာ Caption နှင့် Hashtag ဖန်တီးပါ"),
  component: Page,
});

const copy = async (s: string) => {
  try { await navigator.clipboard.writeText(s); toast.success("ကူးယူပြီးပါပြီ"); } catch { toast.error("ကူးယူ၍ မရပါ"); }
};

function Page() {
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("hype");
  const t = useTask(generateCaption);
  return (
    <div>
      <PageHeader title="မြန်မာ Caption နှင့် Hashtag" desc="ဗီဒီယိုအကြောင်း တိုတိုရေးပြီး Caption ယူပါ။" />
      <DemoNotice />
      <div className="panel mb-5 space-y-3">
        <label className="block text-sm">ဗီဒီယို အကြောင်းအရာ
          <textarea className="field mt-1" rows={3} placeholder="ဥပမာ - Squad wipe 4 kills" value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <label className="block text-sm">လေသံ
          <select className="field mt-1" value={tone} onChange={(e) => setTone(e.target.value)}>
            <option value="hype">တက်ကြွ (Hype)</option><option value="funny">ဟာသ</option><option value="pro">ကျွမ်းကျင်</option>
          </select>
        </label>
        <RunButton status={t.status} label="Caption ဖန်တီးရန်" onClick={() => t.run(topic, tone)} />
      </div>
      <Result status={t.status} error={t.error} empty="Caption မရှိသေးပါ။">
        {t.data && (
          <>
            {t.data.captions.map((c) => (
              <div key={c} className="panel flex items-start justify-between gap-3 text-sm"><span>{c}</span>
                <button aria-label="ကူးရန်" className="btn btn-ghost p-2" onClick={() => copy(c)}><Copy className="h-4 w-4" /></button></div>
            ))}
            <div className="panel flex flex-wrap items-center gap-2">
              {t.data.hashtags.map((h) => <span key={h} className="rounded-full bg-secondary px-3 py-1 text-sm text-accent">{h}</span>)}
              <button className="btn btn-ghost ml-auto text-xs" onClick={() => copy(t.data!.hashtags.join(" "))}>Hashtag အားလုံး ကူးရန်</button>
            </div>
          </>
        )}
      </Result>
    </div>
  );
}
