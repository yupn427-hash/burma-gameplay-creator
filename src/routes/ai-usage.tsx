import { createFileRoute } from "@tanstack/react-router";
import { requireAdminRoute } from "@/lib/admin-route-guard";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, NeonLoading } from "@/components/app/ui";
import { seo } from "@/components/app/ui-helpers";
import { getAiUsageSummary } from "@/lib/ai-usage.functions";
import { getAiAdmins, addAiAdmin, removeAiAdmin } from "@/lib/ai-admin.functions";
import { RefreshCw, ShieldCheck, Coins, Activity, UserRound } from "lucide-react";

type Summary = {
  email: string; isAdmin: boolean;
  limits: { dailyRequests: number | null; monthlyRequests: number | null };
  user: { daily: Stats; monthly: Stats; dailyEstimatedCostUsd: number | null; monthlyEstimatedCostUsd: number | null };
  global?: { daily: Stats; monthly: Stats; dailyEstimatedCostUsd: number | null; monthlyEstimatedCostUsd: number | null; unattributedRequests: number; byModel: {model:string;requests:number}[]; recent: {email:string|null;model:string;task:string;totalTokens:number;createdAt:string}[]; tavily: { configured:boolean; monthlyCreditsUsed:number|null; monthlyCreditLimit:number; remainingCredits:number|null }; brave: { configured:boolean; monthlyRequestsUsed:number|null; monthlyRequestLimit:number; remainingRequests:number|null } };
  pricingConfigured: boolean; period: { monthStart: string; dayStart: string };
};
type Stats = { requests:number; promptTokens:number; outputTokens:number; totalTokens:number; thinkingTokens:number };
export const Route = createFileRoute("/ai-usage")({
  ssr: false,
  beforeLoad: requireAdminRoute,
  head: () => seo("AI Usage", "View personal AI usage and administrator-wide Gemini usage."),
  component: Page,
});
const fmt = (n:number) => new Intl.NumberFormat().format(n);
const usd = (n:number|null) => n === null ? "မသတ်မှတ်ရသေး" : `$${n.toFixed(6)}`;
function Stat({label,value}:{label:string;value:string}) {
  return <div className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums break-words">{value}</p></div>;
}
function StatsPanel({title,stats,cost}:{title:string;stats:Stats;cost:number|null}) {
  return <section className="panel space-y-3"><h2 className="font-semibold">{title}</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Stat label="AI Requests" value={fmt(stats.requests)}/><Stat label="Input Tokens" value={fmt(stats.promptTokens)}/><Stat label="Output Tokens" value={fmt(stats.outputTokens)}/><Stat label="Total Tokens" value={fmt(stats.totalTokens)}/><Stat label="Thinking Tokens" value={fmt(stats.thinkingTokens)}/><Stat label="ခန့်မှန်းကုန်ကျစရိတ် (USD)" value={usd(cost)}/></div></section>;
}
function Page() {
  const [summary,setSummary] = useState<Summary|null>(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [admins,setAdmins] = useState<string[]>([]);
  const [newAdmin,setNewAdmin] = useState("");
  const [adminBusy,setAdminBusy] = useState(false);
  const load = async () => {
    setBusy(true); setError("");
    try {
      const {data,error:authError} = await supabase.auth.getSession();
      if (authError || !data.session) throw new Error("AI အသုံးပြုမှုကို ကြည့်ရန် အကောင့်ဝင်ပါ။");
      const result = await getAiUsageSummary({data:{accessToken:data.session.access_token}});
      setSummary(result as Summary);
      if ((result as Summary).isAdmin) { const a = await getAiAdmins({data:{accessToken:data.session.access_token}}); setAdmins(a.admins); }
    } catch(e) { setError(e instanceof Error ? e.message : "ဒေတာရယူ၍ မရပါ။"); }
    finally { setBusy(false); }
  };
  useEffect(()=>{ void load(); },[]);
  const saveAdmin = async () => { if (!newAdmin.trim()) return; setAdminBusy(true); try { const {data} = await supabase.auth.getSession(); if (!data.session) throw new Error("အကောင့်ဝင်ပါ။"); await addAiAdmin({data:{accessToken:data.session.access_token,email:newAdmin.trim()}}); const a=await getAiAdmins({data:{accessToken:data.session.access_token}}); setAdmins(a.admins); setNewAdmin(""); } catch(e) { setError(e instanceof Error ? e.message : "Admin ထည့်၍မရပါ။"); } finally { setAdminBusy(false); } };
  const deleteAdmin = async (email:string) => { setAdminBusy(true); try { const {data}=await supabase.auth.getSession(); if(!data.session) throw new Error("အကောင့်ဝင်ပါ။"); await removeAiAdmin({data:{accessToken:data.session.access_token,email}}); const a=await getAiAdmins({data:{accessToken:data.session.access_token}}); setAdmins(a.admins); } catch(e) { setError(e instanceof Error ? e.message : "Admin ဖယ်ရှား၍မရပါ။"); } finally { setAdminBusy(false); } };
  return <div className="space-y-5">
    <PageHeader title="AI Usage & Limits" desc="သင့် AI အသုံးပြုမှု၊ သတ်မှတ်ထားသော Limit နှင့် Admin အတွက် App တစ်ခုလုံး၏ Gemini အသုံးပြုမှုကို ကြည့်ရှုပါ။"/>
    <div className="flex justify-end"><button type="button" className="btn btn-secondary" onClick={()=>void load()} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy?"animate-spin":""}`}/> ပြန်လည်စစ်ဆေးရန်</button></div>
    {busy ? <div className="panel"><NeonLoading variant="ai" label="အသုံးပြုမှုမှတ်တမ်း ရယူနေသည်…" caption="AI usage data ကို စစ်ဆေးနေပါသည်" /></div> : error ? <div className="panel text-sm text-destructive">{error}</div> : summary ? <>
      <section className="panel space-y-3"><div className="flex items-center gap-2"><UserRound className="h-5 w-5 text-primary"/><h2 className="font-semibold">Admin စာရင်း — လက်ရှိအကောင့်</h2></div><p className="text-sm text-muted-foreground">{summary.email}</p><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Stat label="နေ့စဉ် Request Limit" value={summary.limits.dailyRequests===null?"မသတ်မှတ်ရသေး":fmt(summary.limits.dailyRequests)}/><Stat label="လစဉ် Request Limit" value={summary.limits.monthlyRequests===null?"မသတ်မှတ်ရသေး":fmt(summary.limits.monthlyRequests)}/></div><p className="text-xs text-muted-foreground">Limit များကို Server Secret/Environment တွင် သတ်မှတ်ထားမှသာ ပြသပါမည်။ လက်ရှိတွင် Limit မသတ်မှတ်ထားပါက အသုံးပြုမှုကို ပိတ်ဆို့ခြင်း မရှိပါ။</p></section>
      {summary.isAdmin && <><StatsPanel title="သင့်အသုံးပြုမှု — ယနေ့ (UTC)" stats={summary.user.daily} cost={summary.user.dailyEstimatedCostUsd}/><StatsPanel title="သင့်အသုံးပြုမှု — ယခုလ (UTC)" stats={summary.user.monthly} cost={summary.user.monthlyEstimatedCostUsd}/></>}
      {summary.isAdmin && <section className="panel space-y-3"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/><h2 className="font-semibold">Admin Email ထည့်သွင်းရန်</h2></div><p className="text-xs text-muted-foreground">ဤစီမံခန့်ခွဲမှုကို Admin များသာ မြင်နိုင်ပြီး Server ကလည်း ခွင့်ပြုချက်ကို သီးခြားစစ်ဆေးပါသည်။ မူလ Bootstrap Admin ကို ဖယ်ရှား၍မရပါ။</p><form className="flex flex-col gap-2 sm:flex-row" onSubmit={e=>{e.preventDefault(); void saveAdmin();}}><input className="field min-w-0 flex-1" type="email" required maxLength={254} value={newAdmin} onChange={e=>setNewAdmin(e.target.value)} placeholder="admin@example.com"/><button className="btn btn-primary" type="submit" disabled={adminBusy}>{adminBusy ? <NeonLoading compact label="လုပ်ဆောင်နေသည်…" /> : "Admin ထည့်ရန်"}</button></form>{summary.isAdmin ? <div className="space-y-2"><h3 className="text-sm font-semibold">လက်ရှိ Admin Email များ</h3>{admins.map(email=><div key={email} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span className="break-all">{email}</span><button type="button" className="btn btn-ghost text-xs" disabled={adminBusy || email.toLowerCase()===summary.email.toLowerCase()} onClick={()=>void deleteAdmin(email)}>{adminBusy ? <NeonLoading compact label="လုပ်ဆောင်နေသည်…" /> : "ဖယ်ရှားရန်"}</button></div>)}</div> : <p className="text-xs text-muted-foreground">သင့်အကောင့်တွင် Admin ခွင့်ပြုချက်မရှိပါက ထည့်သွင်းမှုကို Server က ပယ်ချပါမည်။ မူလ Admin Email ဖြင့် ဝင်ထားကြောင်း စစ်ဆေးပါ။</p>}</section>}
      {summary.isAdmin && !summary.pricingConfigured&&<p className="text-xs text-muted-foreground">လက်ရှိ Model အတွက် စျေးနှုန်းကို အတည်မပြုနိုင်သေးပါ။ GEMINI_INPUT_USD_PER_MILLION နှင့် GEMINI_OUTPUT_USD_PER_MILLION ကို သတ်မှတ်ပါ။</p>}
      {summary.isAdmin && summary.global && <section className="space-y-4 border-t border-border pt-5"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/><h2 className="font-semibold">Admin — App တစ်ခုလုံး</h2></div><div className="panel space-y-3"><h3 className="font-semibold">Tavily Search Credits — ယခုလ (UTC)</h3><div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="API Configuration" value={summary.global.tavily.configured?"Configured":"Not configured"}/><Stat label="အသုံးပြုပြီး Credits" value={summary.global.tavily.monthlyCreditsUsed===null?"မရရှိနိုင်":fmt(summary.global.tavily.monthlyCreditsUsed)+" / "+fmt(summary.global.tavily.monthlyCreditLimit)}/><Stat label="ကျန်ရှိ Credits" value={summary.global.tavily.remainingCredits===null?"မရရှိနိုင်":fmt(summary.global.tavily.remainingCredits)}/></div><p className="text-xs text-muted-foreground">Basic Search တစ်ကြိမ်ကို 1 credit အဖြစ် ခန့်မှန်းမှတ်တမ်းတင်ထားသည်။ Cache hit များသည် credit မတိုးပါ။ Cloudflare KV သည် isolate များအကြား အချိန်နှင့်တစ်ပြေးညီ atomic မဟုတ်သောကြောင့် ဤစာရင်းသည် ခန့်မှန်းတန်ဖိုးဖြစ်ပြီး Tavily Dashboard ၏ official usage ကို အစားမထိုးပါ။</p></div><div className="panel space-y-3"><h3 className="font-semibold">Brave Search Backup — ယခုလ (UTC)</h3><div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="API Configuration" value={summary.global.brave.configured?"Configured":"Not configured"}/><Stat label="အသုံးပြုပြီး Requests" value={summary.global.brave.monthlyRequestsUsed===null?"မရရှိနိုင်":fmt(summary.global.brave.monthlyRequestsUsed)+" / "+fmt(summary.global.brave.monthlyRequestLimit)}/><Stat label="ကျန်ရှိ Requests" value={summary.global.brave.remainingRequests===null?"မရရှိနိုင်":fmt(summary.global.brave.remainingRequests)}/></div><p className="text-xs text-muted-foreground">Tavily မအောင်မြင်သည့်အခါမှသာ Brave ကို fallback အဖြစ်ခေါ်သည်။ KV counter သည် 900 requests အထိ best-effort safety limit ဖြစ်ပြီး Brave Dashboard ၏ official usage ကို အစားမထိုးပါ။</p></div><StatsPanel title="Global Usage — ယနေ့ (UTC)" stats={summary.global.daily} cost={summary.global.dailyEstimatedCostUsd}/><StatsPanel title="Global Usage — ယခုလ (UTC)" stats={summary.global.monthly} cost={summary.global.monthlyEstimatedCostUsd}/><div className="panel space-y-3"><h3 className="font-semibold">Model အလိုက် Request</h3>{summary.global.byModel.map(x=><div key={x.model} className="flex justify-between gap-3 text-sm"><span>{x.model}</span><span className="tabular-nums">{fmt(x.requests)}</span></div>)}<p className="text-xs text-muted-foreground">အသုံးပြုသူနှင့် မချိတ်ဆက်နိုင်သော Request: {fmt(summary.global.unattributedRequests)}</p></div><div className="panel space-y-3"><h3 className="font-semibold">နောက်ဆုံး Request ၁၀၀</h3><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-border"><th className="p-2">အချိန်</th><th className="p-2">Account</th><th className="p-2">Task / Model</th><th className="p-2 text-right">Tokens</th></tr></thead><tbody>{summary.global.recent.map((r,i)=><tr key={i} className="border-b border-border/60"><td className="p-2 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td><td className="p-2">{r.email??"Unknown"}</td><td className="p-2">{r.task}<br/><span className="text-muted-foreground">{r.model}</span></td><td className="p-2 text-right tabular-nums">{fmt(r.totalTokens)}</td></tr>)}</tbody></table></div></div></section>}
      {summary.isAdmin && <p className="text-xs text-muted-foreground">မှတ်ချက် — Gemini Usage Metadata ကိုသာ မှတ်တမ်းတင်ပါသည်။ Cache မှ ပြန်ရသော AI အဖြေများနှင့် အခြား Provider များ မပါဝင်နိုင်ပါ။ လက်ရှိ AI_MODEL မသတ်မှတ်ထားပါက gemini-3.5-flash-lite ကို အသုံးပြုသည်ဟု ယူဆပြီး တရားဝင် Standard စျေးနှုန်း Input $0.30 / Output $2.50 per 1M tokens ဖြင့် ခန့်မှန်းတွက်ချက်ထားပါသည်။</p>}{!summary.isAdmin && <section className="panel text-sm text-muted-foreground">ဤစာမျက်နှာရှိ AI အသုံးပြုမှု၊ Limit နှင့် ကုန်ကျစရိတ်အသေးစိတ်များကို Admin များသာ ကြည့်ရှုနိုင်ပါသည်။</section>}
    </>:null}
  </div>;
}
