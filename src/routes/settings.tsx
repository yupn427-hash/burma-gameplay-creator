import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Link2, Upload, Unplug } from "lucide-react";
import { integrations } from "@/lib/services";
import { PageHeader, seo } from "@/components/app/ui";

type TikTokStatus = { connected: boolean; displayName?: string | null; avatarUrl?: string | null; scopes?: string[]; mode?: "production" | "sandbox"; configuration?: { productionConfigured: boolean; sandboxConfigured: boolean } };

export const Route = createFileRoute("/settings")({
  head: () => seo("ဆက်တင်", "ဘာသာစကား၊ ဗီဒီယိုပုံစံ နှင့် ချိတ်ဆက်မှု ဆက်တင်များ"),
  component: Page,
});

function Page() {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [tiktokStatus, setTiktokStatus] = useState<{ productionConfigured: boolean; sandboxConfigured: boolean } | null>(null);
  const [account, setAccount] = useState<TikTokStatus | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const refreshTikTok = async () => {
    try {
      const response = await fetch("/api/tiktok/status", { cache: "no-store" });
      if (response.ok) {
        const result = await response.json() as TikTokStatus;
        setTiktokStatus(result.configuration ?? null);
        setAccount(result);
      }
    } catch {
      setAccount({ connected: false });
    }
  };

  useEffect(() => { void refreshTikTok(); }, []);

  const save = async () => {
    setSaving(true); await new Promise((r) => setTimeout(r, 700)); setSaving(false);
    toast.success("ဆက်တင် သိမ်းပြီးပါပြီ");
  };

  const uploadVideo = async () => {
    if (!video) { toast.error("TikTok သို့ပို့မည့် Video ဖိုင် ရွေးပါ"); return; }
    setUploading(true);
    try {
      const body = new FormData();
      body.set("video", video);
      const response = await fetch("/api/tiktok/upload", { method: "POST", body });
      const result = await response.json() as { success?: boolean; message?: string; error?: string };
      if (!response.ok || !result.success) throw new Error(result.error ?? "Upload မအောင်မြင်ပါ");
      toast.success(result.message ?? "TikTok Inbox သို့ ပို့ပြီးပါပြီ");
      setVideo(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload မအောင်မြင်ပါ");
    } finally {
      setUploading(false);
    }
  };

  const disconnect = async () => {
    const response = await fetch("/api/tiktok/status", { method: "DELETE" });
    if (response.ok) {
      setAccount({ connected: false });
      toast.success("TikTok အကောင့် ချိတ်ဆက်မှု ဖြုတ်ပြီးပါပြီ");
    } else toast.error("ချိတ်ဆက်မှု ဖြုတ်၍ မရပါ");
  };

  const rows = [
    { l: "AI စာသား (အိုင်ဒီယာ၊ Caption၊ အကြံ)", on: integrations.aiText },
    { l: "TikTok API", on: Boolean(account?.connected) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="ဆက်တင်" desc="အခြေခံ ဆက်တင်များနှင့် ချိတ်ဆက်မှု အခြေအနေ။" />
      <div className="panel space-y-3">
        <label className="block text-sm">ချန်နယ် အမည်<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="ဥပမာ - MM Gamer" /></label>
        <label className="block text-sm">ဘာသာစကား<select className="field mt-1"><option>မြန်မာ</option><option>English</option></select></label>
        <div className="text-sm">ဗီဒီယို ပုံစံ: <b className="text-primary">16:9 Landscape</b> <span className="text-muted-foreground">(ပုံသေ — 9:16 သို့ မပြောင်းပါ)</span></div>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <><Loader2 className="h-4 w-4 animate-spin" />သိမ်းနေသည်...</> : "သိမ်းရန်"}</button>
      </div>

      <div className="panel">
        <h2 className="mb-3 font-semibold">ချိတ်ဆက်မှုများ</h2>
        {rows.map((r) => (
          <div key={r.l} className="flex items-center justify-between border-b border-border py-2 text-sm last:border-0">
            <span>{r.l}</span>
            <span className={r.on ? "text-success" : "text-muted-foreground"}>{r.on ? "ချိတ်ဆက်ပြီး" : "မချိတ်ဆက်ရသေး"}</span>
          </div>
        ))}
        <div className="mt-4 rounded-lg border border-border bg-secondary/40 p-3 text-sm">
          <h3 className="font-semibold">TikTok အကောင့်</h3>
          {account?.connected ? (
            <div className="mt-3 space-y-3">
              <div className="flex items-center gap-3">
                {account.avatarUrl && <img src={account.avatarUrl} alt="" className="h-10 w-10 rounded-full" />}
                <div><p className="font-medium">{account.displayName || "TikTok အကောင့် ချိတ်ဆက်ပြီး"}</p><p className="text-xs text-muted-foreground">Login Kit ချိတ်ဆက်မှု အောင်မြင်ပါသည် · {account.mode === "sandbox" ? "Sandbox စမ်းသပ်မှု" : "Production"}</p></div>
              </div>
              <p className="text-xs text-muted-foreground">ခွင့်ပြုချက်များ: {(account.scopes ?? []).join(", ") || "မသိရှိပါ"}</p>
              <p className="text-xs leading-5 text-muted-foreground">TikTok Analyzer အတွက် user.info.profile နှင့် user.info.stats ခွင့်ပြုချက်များ လိုအပ်ပါသည်။ ခွင့်ပြုချက်အသစ်ရယူရန် အကောင့်ကို ဖြုတ်ပြီး ပြန်ချိတ်ဆက်ပါ။ TikTok Developer Portal တွင် Scope များဖွင့်ထားပြီး App Review အတည်ပြုထားရန်လည်း လိုအပ်နိုင်ပါသည်။</p>
              <div className="space-y-2 border-t border-border pt-3">
                <label className="block text-sm">TikTok သို့ Draft ပို့မည့် Video (MP4, MOV, WEBM · 50 MB အောက်)
                  <input className="field mt-1" type="file" accept="video/mp4,video/quicktime,video/webm" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
                </label>
                {video && <p className="text-xs text-muted-foreground">{video.name} · {(video.size / (1024 * 1024)).toFixed(1)} MB</p>}
                <button className="btn btn-primary" onClick={uploadVideo} disabled={uploading || !video}>
                  {uploading ? <><Loader2 className="h-4 w-4 animate-spin" />ပို့နေသည်...</> : <><Upload className="h-4 w-4" />TikTok Draft သို့ ပို့ရန်</>}
                </button>
                <p className="text-xs leading-5 text-muted-foreground">Draft ကို TikTok Inbox မှာ ဝင်စစ်ပြီး Edit လုပ်ကာ ကိုယ်တိုင် Post တင်ရပါမယ်။ App က အလိုအလျောက် Public မတင်ပါ။</p>
              </div>
              <button className="btn btn-ghost" onClick={disconnect}><Unplug className="h-4 w-4" />အကောင့် ချိတ်ဆက်မှု ဖြုတ်ရန်</button>
            </div>
          ) : (
            <div className="mt-2 space-y-3">
              <p className="text-xs leading-6 text-muted-foreground">စမ်းသပ်ရန် Sandbox ကိုရွေးပါ။ Production ကို TikTok App Review အတည်ပြုပြီးမှ အသုံးပြုပါ။</p>
              <div className="flex flex-wrap gap-2">
                <a className="btn btn-primary inline-flex" href="/api/tiktok/oauth?mode=sandbox" aria-disabled={!tiktokStatus?.sandboxConfigured} onClick={(e) => { if (!tiktokStatus?.sandboxConfigured) e.preventDefault(); }}><Link2 className="h-4 w-4" />Sandbox ဖြင့် ချိတ်ဆက်ရန်</a>
                <a className="btn btn-ghost inline-flex" href="/api/tiktok/oauth?mode=production" aria-disabled={!tiktokStatus?.productionConfigured} onClick={(e) => { if (!tiktokStatus?.productionConfigured) e.preventDefault(); }}>Production ဖြင့် ချိတ်ဆက်ရန်</a>
              </div>
              {!tiktokStatus?.sandboxConfigured && <p className="text-xs text-amber-600">Sandbox Credentials ကို Cloudflare Variables ထဲ မထည့်ရသေးပါ။</p>}
            </div>
          )}
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="font-semibold">Server Configuration</h3>
            <ul className="mt-2 space-y-1 text-xs">
              <li>Production Credentials: {tiktokStatus ? (tiktokStatus.productionConfigured ? "ပြည့်စုံ" : "မပြည့်စုံ") : "စစ်ဆေးနေသည်..."}</li>
              <li>Sandbox Credentials: {tiktokStatus ? (tiktokStatus.sandboxConfigured ? "ပြည့်စုံ" : "မပြည့်စုံ") : "စစ်ဆေးနေသည်..."}</li>
              <li>KV Storage: {account === null ? "စစ်ဆေးနေသည်..." : "အခြေအနေကို API မှ စစ်ဆေးထားသည်"}</li>
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Client Secret နှင့် Access Token များကို Browser ထဲသို့ မပို့ပါ။ Sandbox နှင့် Production Credentials ကို Cloudflare Worker Variables တွင် သီးခြားထည့်ပါ။</p>
          </div>
        </div>
        <a className="btn btn-ghost mt-3 inline-flex" href="https://developers.tiktok.com/" target="_blank" rel="noreferrer">TikTok for Developers ဖွင့်ရန်</a>
      </div>
    </div>
  );
}
