import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";
import { getAiUsageSummary } from "@/lib/ai-usage.functions";
import { getAiAdmins, addAiAdmin, removeAiAdmin } from "@/lib/ai-admin.functions";
import { Loader2, RefreshCw, ShieldCheck, Coins, Activity, UserRound } from "lucide-react";

type Summary = {
  email: string; isAdmin: boolean;
  limits: { dailyRequests: number | null; monthlyRequests: number | null };
  user: { daily: Stats; monthly: Stats; dailyEstimatedCostUsd: number | null; monthlyEstimatedCostUsd: number | null };
  global?: { daily: Stats; monthly: Stats; dailyEstimatedCostUsd: number | null; monthlyEstimatedCostUsd: number | null; unattributedRequests: number; byModel: {model:string;requests:number}[]; recent: {email:string|null;model:string;task:string;totalTokens:number;createdAt:string}[] };
  pricingConfigured: boolean; period: { monthStart: string; dayStart: string };
};
type Stats = { requests:number; promptTokens:number; outputTokens:number; totalTokens:number; thinkingTokens:number };
export const Route = createFileRoute("/ai-usage")({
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
    <div className="flex justify-end"><button className="btn btn-secondary" onClick={()=>void load()} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy?"animate-spin":""}`}/> ပြန်လည်စစ်ဆေးရန်</button></div>
    {busy ? <div className="panel flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin"/> အသုံးပြုမှုမှတ်တမ်း ရယူနေသည်…</div> : error ? <div className="panel text-sm text-destructive">{error}</div> : summary ? <>
      <section className="panel space-y-3"><div className="flex items-center gap-2"><UserRound className="h-5 w-5 text-primary"/><h2 className="font-semibold">သင့်အကောင့်</h2></div><p className="text-sm text-muted-foreground">{summary.email}</p><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Stat label="နေ့စဉ် Request Limit" value={summary.limits.dailyRequests===null?"မသတ်မှတ်ရသေး":fmt(summary.limits.dailyRequests)}/><Stat label="လစဉ် Request Limit" value={summary.limits.monthlyRequests===null?"မသတ်မှတ်ရသေး":fmt(summary.limits.monthlyRequests)}/></div><p className="text-xs text-muted-foreground">Limit များကို Server Secret/Environment တွင် သတ်မှတ်ထားမှသာ ပြသပါမည်။ လက်ရှိတွင် Limit မသတ်မှတ်ထားပါက အသုံးပြုမှုကို ပိတ်ဆို့ခြင်း မရှိပါ။</p></section>
      <StatsPanel title="သင့်အသုံးပြုမှု — ယနေ့ (UTC)" stats={summary.user.daily} cost={summary.user.dailyEstimatedCostUsd}/>
      <StatsPanel title="သင့်အသုံးပြုမှု — ယခုလ (UTC)" stats={summary.user.monthly} cost={summary.user.monthlyEstimatedCostUsd}/>
      <section className="panel space-y-3"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/><h2 className="font-semibold">Admin Email ထည့်သွင်းရန်</h2></div><p className="text-xs text-muted-foreground">Email ထည့်ရန်အကွက်ကို ဒီနေရာမှာ အမြဲမြင်ရပါမည်။ Admin ခွင့်ပြုချက်ကို Server က သီးခြားစစ်ဆေးပြီး ခွင့်ပြုထားသော Admin သာ စာရင်းပြောင်းလဲနိုင်ပါသည်။ မူလ Bootstrap Admin ကို ဖယ်ရှား၍မရပါ။</p><form className="flex flex-col gap-2 sm:flex-row" onSubmit={e=>{e.preventDefault(); void saveAdmin();}}><input className="field min-w-0 flex-1" type="email" required maxLength={254} value={newAdmin} onChange={e=>setNewAdmin(e.target.value)} placeholder="admin@example.com"/><button className="btn btn-primary" type="submit" disabled={adminBusy}>Admin ထည့်ရန်</button></form>{summary.isAdmin ? <div className="space-y-2"><h3 className="text-sm font-semibold">လက်ရှိ Admin Email များ</h3>{admins.map(email=><div key={email} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"><span className="break-all">{email}</span><button className="btn btn-ghost text-xs" disabled={adminBusy || email.toLowerCase()===summary.email.toLowerCase()} onClick={()=>void deleteAdmin(email)}>ဖယ်ရှားရန်</button></div>)}</div> : <p className="text-xs text-muted-foreground">သင့်အကောင့်တွင် Admin ခွင့်ပြုချက်မရှိပါက ထည့်သွင်းမှုကို Server က ပယ်ချပါမည်။ မူလ Admin Email ဖြင့် ဝင်ထားကြောင်း စစ်ဆေးပါ။</p>}</section>
      {!summary.isAdmin && <section className="panel space-y-3 border-amber-500/30"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-amber-500"/><h2 className="font-semibold">Admin Email စီမံခန့်ခွဲမှု</h2></div><p className="text-sm text-muted-foreground">Admin Email ထည့်ရန်/ဖယ်ရှားရန် ခွင့်ပြုချက်ရှိသော Admin အကောင့်ဖြင့် ဝင်ထားရပါမည်။ လက်ရှိဝင်ထားသော Email — <strong className="break-all text-foreground">{summary.email}</strong></p><p className="text-sm">ဒီအကောင့်မှာ Admin ခွင့်ပြုချက် မရှိသေးပါ။ မူလ Admin အကောင့် <strong>mickymouse.than@gmail.com</strong> ဖြင့် ဝင်ပြီး ဒီစာမျက်နှာကို ပြန်ဖွင့်ပါ။ ထို့နောက် Admin Management အောက်တွင် Email ထည့်ရန်အကွက် ပေါ်လာပါမည်။</p></section>}
      {!summary.pricingConfigured&&<p className="text-xs text-muted-foreground">Gemini စျေးနှုန်းကို Environment တွင် မသတ်မှတ်ရသေးသဖြင့် ကုန်ကျစရိတ်ကို ခန့်မှန်းမပြသပါ။ Token အရေအတွက်ကို Provider Usage Metadata မှ မှတ်တမ်းတင်ထားပါသည်။</p>}
      {summary.isAdmin && summary.global && <section className="space-y-4 border-t border-border pt-5"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/><h2 className="font-semibold">Admin — App တစ်ခုလုံး</h2></div><StatsPanel title="Global Usage — ယနေ့ (UTC)" stats={summary.global.daily} cost={summary.global.dailyEstimatedCostUsd}/><StatsPanel title="Global Usage — ယခုလ (UTC)" stats={summary.global.monthly} cost={summary.global.monthlyEstimatedCostUsd}/><div className="panel space-y-3"><h3 className="font-semibold">Model အလိုက် Request</h3>{summary.global.byModel.map(x=><div key={x.model} className="flex justify-between gap-3 text-sm"><span>{x.model}</span><span className="tabular-nums">{fmt(x.requests)}</span></div>)}<p className="text-xs text-muted-foreground">အသုံးပြုသူနှင့် မချိတ်ဆက်နိုင်သော Request: {fmt(summary.global.unattributedRequests)}</p></div><div className="panel space-y-3"><h3 className="font-semibold">နောက်ဆုံး Request ၁၀၀</h3><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-border"><th className="p-2">အချိန်</th><th className="p-2">Account</th><th className="p-2">Task / Model</th><th className="p-2 text-right">Tokens</th></tr></thead><tbody>{summary.global.recent.map((r,i)=><tr key={i} className="border-b border-border/60"><td className="p-2 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td><td className="p-2">{r.email??"Unknown"}</td><td className="p-2">{r.task}<br/><span className="text-muted-foreground">{r.model}</span></td><td className="p-2 text-right tabular-nums">{fmt(r.totalTokens)}</td></tr>)}</tbody></table></div></div></section>}
      <p className="text-xs text-muted-foreground">မှတ်ချက် — ယခုစနစ်သည် Gemini မှ ပြန်ပေးသော Usage Metadata ကို မှတ်တမ်းတင်ပါသည်။ Cache မှ ပြန်ရသော AI အဖြေများနှင့် အခြား Provider များကို ဤစာရင်းတွင် မပါဝင်နိုင်ပါ။</p>
    </>:null}
  </div>;
}
