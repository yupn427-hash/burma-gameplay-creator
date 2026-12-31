import { createFileRoute } from "@tanstack/react-router";
import { requireAdminRoute } from "@/lib/admin-route-guard";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, NeonLoading } from "@/components/app/ui";
import { seo } from "@/components/app/ui-helpers";
import {
  BrainCircuit, RefreshCw, Search, Save, Trash2, Power, Sparkles,
  Database, ShieldCheck, Pencil, X, RotateCcw,
} from "lucide-react";
import {
  listAiLearningMemories, updateAiLearningMemory, deleteAiLearningMemory,
  reindexAiLearningMemories, searchAiLearningMemories,
} from "@/lib/ai-learning-memory-admin.functions";

type Memory = {
  id: string; task: string; lesson: string; confidence: number; evidence_count: number;
  tags: string[]; is_active: boolean; usage_count: number; created_at: string;
  updated_at: string; last_evidence_at: string; last_used_at: string | null;
  embedding_model: string | null; embedding_updated_at: string | null; similarity?: number;
};
export const Route = createFileRoute("/ai-learning-memory")({
  ssr: false,
  beforeLoad: requireAdminRoute,
  head: () => seo("AI Learning Memory", "Manage the shared AI learning memory and semantic search."),
  component: Page,
});
const pct = (value: number) => `${Math.round(value * 100)}%`;
function Page() {
  const [rows, setRows] = useState<Memory[]>([]);
  const [results, setResults] = useState<Memory[] | null>(null);
  const [query, setQuery] = useState("");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [busy, setBusy] = useState(true);
  const [searchBusy, setSearchBusy] = useState(false);
  const [reindexBusy, setReindexBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState<Memory | null>(null);
  const [editTask, setEditTask] = useState("");
  const [editLesson, setEditLesson] = useState("");
  const [editConfidence, setEditConfidence] = useState("0.7");
  const [editTags, setEditTags] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async (showSpinner = true) => {
    if (showSpinner) setBusy(true);
    setError("");
    try {
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError || !data.session) throw new Error("AI Learning Memory ကို စီမံရန် အကောင့်ဝင်ပါ။");
      setToken(data.session.access_token);
      const memories = await listAiLearningMemories({ data: { accessToken: data.session.access_token, includeInactive } });
      setRows(memories as Memory[]);
      setResults(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Memory စာရင်း ရယူ၍ မရပါ။");
    } finally {
      if (showSpinner) setBusy(false);
    }
  }, [includeInactive]);
  useEffect(() => { void refresh(); }, [refresh]);

  const visibleRows = useMemo(() => {
    const source = results ?? rows;
    if (results) return source;
    const term = query.trim().toLocaleLowerCase();
    if (!term) return source;
    return source.filter(x => x.task.toLocaleLowerCase().includes(term) || x.lesson.toLocaleLowerCase().includes(term) || x.tags.some(t => t.toLocaleLowerCase().includes(term)));
  }, [rows, results, query]);

  const runSearch = async () => {
    if (query.trim().length < 2) { setError("Semantic Search အတွက် စာလုံး ၂ လုံးထက်ပို ထည့်ပါ။"); return; }
    setSearchBusy(true); setError(""); setNotice("");
    try {
      const found = await searchAiLearningMemories({ data: { accessToken: token, task: "*", query: query.trim() } });
      setResults(found as Memory[]);
      setNotice(`အဓိပ္ပာယ်အရ ဆင်တူတဲ့ Memory ${found.length} ခု ရှာတွေ့ပါတယ်။`);
    } catch (e) { setError(e instanceof Error ? e.message : "Semantic Search မအောင်မြင်ပါ။"); }
    finally { setSearchBusy(false); }
  };
  const beginEdit = (row: Memory) => {
    setEditing(row); setEditTask(row.task); setEditLesson(row.lesson);
    setEditConfidence(String(row.confidence)); setEditTags(row.tags.join(", "));
    setEditActive(row.is_active); setError(""); setNotice("");
  };
  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const confidence = Number(editConfidence);
      if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("Confidence ကို 0 မှ 1 အတွင်း ထည့်ပါ။");
      const result = await updateAiLearningMemory({ data: {
        accessToken: token, id: editing.id, task: editTask.trim(), lesson: editLesson.trim(),
        confidence, tags: editTags.split(",").map(x => x.trim()).filter(Boolean).slice(0, 12), isActive: editActive,
      }});
      setEditing(null);
      setNotice(result.embeddingUpdated ? "Memory ကို ပြင်ဆင်ပြီး Embedding အသစ်ပါ ထုတ်ပေးပြီးပါပြီ။" : "Memory ကို ပြင်ဆင်ပြီးပါပြီ။ Embedding ကို နောက်တစ်ကြိမ် ပြန်တည်ဆောက်ပါမည်။");
      await refresh(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Memory သိမ်း၍ မရပါ။"); }
    finally { setSaving(false); }
  };
  const toggleActive = async (row: Memory) => {
    try {
      await updateAiLearningMemory({ data: {
        accessToken: token, id: row.id, task: row.task, lesson: row.lesson,
        confidence: Number(row.confidence), tags: row.tags, isActive: !row.is_active,
      }});
      setNotice(row.is_active ? "Memory ကို ပိတ်ထားပါပြီ။" : "Memory ကို ပြန်ဖွင့်ပြီးပါပြီ။");
      await refresh(false);
    } catch (e) { setError(e instanceof Error ? e.message : "အခြေအနေ ပြောင်း၍မရပါ။"); }
  };
  const remove = async (row: Memory) => {
    if (!window.confirm("ဒီ Learning Memory ကို အပြီးဖျက်မှာ သေချာပါသလား။")) return;
    try {
      await deleteAiLearningMemory({ data: { accessToken: token, id: row.id } });
      setNotice("Memory ကို ဖျက်ပြီးပါပြီ။");
      await refresh(false);
    } catch (e) { setError(e instanceof Error ? e.message : "ဖျက်၍မရပါ။"); }
  };
  const reindex = async () => {
    setReindexBusy(true); setError(""); setNotice("");
    try {
      const result = await reindexAiLearningMemories({ data: { accessToken: token } });
      setNotice(`စစ်ဆေး ${result.scanned} ခု၊ Embedding ပြန်တည်ဆောက် ${result.indexed} ခု ပြီးပါပြီ။ လိုအပ်နေသေးလျှင် ထပ်နှိပ်ပါ။`);
      await refresh(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Embedding ပြန်တည်ဆောက်၍ မရပါ။"); }
    finally { setReindexBusy(false); }
  };

  return <div className="space-y-5">
    <PageHeader title="AI Learning Memory" desc="AI Provider အားလုံးအတွက် သင်ခန်းစာများကို ရှာဖွေ၊ စစ်ဆေး၊ ပြင်ဆင်ပြီး စီမံခန့်ခွဲပါ။"/>
    <section className="panel space-y-3">
      <div className="flex items-center gap-2"><BrainCircuit className="h-5 w-5 text-primary"/><h2 className="font-semibold">Shared Memory Control Center</h2></div>
      <p className="text-sm text-muted-foreground">Burmese နှင့် English အပါအဝင် စကားလုံးတူမှသာမက အဓိပ္ပာယ်ဆင်တူမှုအရ Memory ရှာဖွေပါ။ AI Reviewer မှ ရရှိသော သင်ခန်းစာများကို ဒီနေရာတွင် စီမံနိုင်သည်။</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/><input className="field w-full pl-9" value={query} onChange={e=>{setQuery(e.target.value);setResults(null);}} onKeyDown={e=>{if(e.key==="Enter") void runSearch();}} placeholder="ဥပမာ - Burmese output quality, game accuracy…"/></div>
        <button className="btn btn-primary" type="button" onClick={()=>void runSearch()} disabled={searchBusy || busy || !token}><Search className="h-4 w-4"/>{searchBusy ? <NeonLoading compact label="ရှာနေသည်…" /> : "Semantic Search"}</button>
        <button className="btn btn-secondary" type="button" onClick={()=>{setQuery("");setResults(null);}}><RotateCcw className="h-4 w-4"/> Reset</button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeInactive} onChange={e=>setIncludeInactive(e.target.checked)}/> ပိတ်ထားသော Memory များပါ ပြရန်</label>
        <button className="btn btn-secondary" type="button" onClick={()=>void reindex()} disabled={reindexBusy || busy || !token}><Sparkles className="h-4 w-4"/>{reindexBusy ? <NeonLoading compact label="ပြန်တည်ဆောက်နေသည်…" /> : "Embedding ပြန်တည်ဆောက်ရန် (25 ခု)"}</button>
      </div>
    </section>
    {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm text-primary">{notice}</div>}
    {editing && <section className="panel space-y-3">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Memory ပြင်ဆင်ရန်</h2><button className="btn btn-ghost" type="button" onClick={()=>setEditing(null)}><X className="h-4 w-4"/> ပိတ်ရန်</button></div>
      <label className="block space-y-1 text-sm"><span>Task (general အတွက် * ထားပါ)</span><input className="field w-full" maxLength={80} value={editTask} onChange={e=>setEditTask(e.target.value)}/></label>
      <label className="block space-y-1 text-sm"><span>Learning Lesson</span><textarea className="field min-h-28 w-full" minLength={30} maxLength={1200} value={editLesson} onChange={e=>setEditLesson(e.target.value)}/></label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm"><span>Confidence (0–1)</span><input className="field w-full" type="number" min="0" max="1" step="0.01" value={editConfidence} onChange={e=>setEditConfidence(e.target.value)}/></label>
        <label className="block space-y-1 text-sm"><span>Tags (comma separated)</span><input className="field w-full" value={editTags} onChange={e=>setEditTags(e.target.value)} placeholder="accuracy, language, schema"/></label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editActive} onChange={e=>setEditActive(e.target.checked)}/> AI က ဒီ Memory ကို ဆက်အသုံးပြုခွင့်ပေးမယ်</label>
      <button className="btn btn-primary" type="button" onClick={()=>void saveEdit()} disabled={saving || editTask.trim().length===0 || editLesson.trim().length<30}><Save className="h-4 w-4"/>{saving ? <NeonLoading compact label="သိမ်းနေသည်…" /> : "ပြင်ဆင်ချက် သိမ်းရန်"}</button>
    </section>}
    <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-2"><Database className="h-4 w-4 text-primary"/><h2 className="font-semibold">{results ? "Semantic Search ရလဒ်" : "သိမ်းထားသော Memory များ"}</h2></div><button className="btn btn-ghost" type="button" onClick={()=>void refresh()} disabled={busy}><RefreshCw className={`h-4 w-4 ${busy?"animate-spin":""}`}/> Refresh</button></div>
    {busy ? <div className="panel"><NeonLoading variant="agent" label="Memory စာရင်း ရယူနေသည်…" caption="သိမ်းဆည်းထားသော AI Memory များကို ဖတ်ရှုနေပါသည်" /></div> : visibleRows.length===0 ? <div className="panel py-10 text-center text-sm text-muted-foreground">ပြသရန် Memory မရှိသေးပါ။ Reviewer Audit မှ သင်ခန်းစာအသစ်များ ရရှိလာသည်နှင့် ဒီနေရာတွင် ပေါ်လာပါမည်။</div> : <div className="space-y-3">
      {visibleRows.map(row=><article key={row.id} className="panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{row.task==="*"?"General":row.task}</span><span className={`rounded-full px-2.5 py-1 text-xs ${row.is_active?"bg-emerald-500/10 text-emerald-600":"bg-muted text-muted-foreground"}`}>{row.is_active?"Active":"Inactive"}</span>{typeof row.similarity==="number"&&<span className="rounded-full bg-sky-500/10 px-2.5 py-1 text-xs text-sky-600">Similarity {pct(row.similarity)}</span>}</div>
          <span className="text-xs text-muted-foreground">Confidence {pct(Number(row.confidence))} · Evidence {row.evidence_count}</span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-6">{row.lesson}</p>
        {row.tags?.length>0&&<div className="flex flex-wrap gap-1.5">{row.tags.map(tag=><span key={tag} className="rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground">{tag}</span>)}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span className="text-xs text-muted-foreground">{row.embedding_model?"Semantic ready":"Embedding pending"} · Used {row.usage_count} times</span>
          <div className="flex flex-wrap gap-1"><button className="btn btn-ghost text-xs" type="button" onClick={()=>beginEdit(row)}><Pencil className="h-3.5 w-3.5"/> Edit</button><button className="btn btn-ghost text-xs" type="button" onClick={()=>void toggleActive(row)}><Power className="h-3.5 w-3.5"/>{row.is_active?"Disable":"Enable"}</button><button className="btn btn-ghost text-xs text-destructive" type="button" onClick={()=>void remove(row)}><Trash2 className="h-3.5 w-3.5"/> Delete</button></div>
        </div>
      </article>)}
    </div>}
    <section className="panel flex items-start gap-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary"/><p>ဒီစာမျက်နှာကို Admin အကောင့်များသာ ဝင်ရောက်နိုင်သည်။ Memory ကို AI က အထောက်အကူပြု သင်ခန်းစာအဖြစ်သာ သုံးပြီး User request၊ verified facts၊ privacy နှင့် safety စည်းမျဉ်းများကို ကျော်လွှားခွင့် မရှိပါ။</p></section>
  </div>;
}
