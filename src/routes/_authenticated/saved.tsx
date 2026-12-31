import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Trash2, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, NeonLoading } from "@/components/app/ui";
import { seo } from "@/components/app/ui-helpers";
import { getCreatorPreferences } from "@/lib/creator-preferences";

type SavedIdea = { id: string; game: string | null; idea: string; created_at?: string };

const sourceLabels: Record<string, string> = {
  captions: "Caption နှင့် Hashtag",
  growth: "TikTok တိုးတက်ရေး",
  editing: "တည်းဖြတ်ရေး အကူ",
  "tiktok-analyzer": "TikTok အကောင့် သုံးသပ်ချက်",
};

function getDisplayTitle(game: string | null, en: boolean) {
  const labels = en ? { captions: "Captions & Hashtags", growth: "TikTok Growth", editing: "Editing Assistant", "tiktok-analyzer": "TikTok Account Analysis" } : sourceLabels;
  if (!game?.startsWith("AI_RESULT|")) return game || (en ? "Content Ideas" : "Content အိုင်ဒီယာ");
  const [, source, ...title] = game.split("|");
  return `${labels[source as keyof typeof labels] ?? (en ? "AI Result" : "AI ရလဒ်")} · ${title.join("|")}`;
}

export const Route = createFileRoute("/_authenticated/saved")({
  head: () => seo("သိမ်းထားသော မှတ်တမ်းများ", "သင့်အကောင့်တွင် သိမ်းထားသော Content အိုင်ဒီယာများကို ပြန်ကြည့်ပါ"),
  component: Page,
});

function Page() {
  const en = getCreatorPreferences().language === "en";
  const [items, setItems] = useState<SavedIdea[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const loadController = useRef<AbortController | null>(null);
  const deleteController = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    const { data, error } = await supabase
      .from("content_ideas")
      .select("id, game, idea, created_at")
      .order("created_at", { ascending: false })
      .abortSignal(controller.signal);
    if (!controller.signal.aborted) {
      if (error) {
        toast.error("သိမ်းထားသော အိုင်ဒီယာများကို ဖတ်၍ မရပါ: " + error.message);
        setItems([]);
      } else {
        setItems((data ?? []) as SavedIdea[]);
      }
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); return () => { loadController.current?.abort(); deleteController.current?.abort(); }; }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return items;
    return items.filter((item) => (item.game ?? "").toLocaleLowerCase().includes(q) || item.idea.toLocaleLowerCase().includes(q));
  }, [items, query]);

  const remove = async (id: string) => {
    deleteController.current?.abort();
    const controller = new AbortController();
    deleteController.current = controller;
    setDeleting(id);
    const { error } = await supabase.from("content_ideas").delete().eq("id", id).abortSignal(controller.signal);
    if (!controller.signal.aborted) {
      if (error) toast.error("ဖျက်၍ မရပါ: " + error.message);
      else {
        setItems((current) => current.filter((item) => item.id !== id));
        toast.success("မှတ်တမ်းကို ဖျက်ပြီးပါပြီ");
      }
      setDeleting(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="သိမ်းထားသော မှတ်တမ်းများ" desc="သင့်အကောင့်ထဲ သိမ်းထားသော Content အိုင်ဒီယာ၊ Caption၊ Hashtag နှင့် TikTok သုံးသပ်ချက်များကို ပြန်ကြည့်ပြီး မလိုတော့ပါက ဖျက်နိုင်ပါသည်။" />
      <div className="panel flex flex-col gap-3 sm:flex-row">
        <input className="field flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={en ? "Search by type, title, or content..." : "အမျိုးအစား၊ ခေါင်းစဉ် သို့မဟုတ် အကြောင်းအရာဖြင့် ရှာရန်..."} />
        <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" /> {en ? "Refresh" : "ပြန်ဖတ်ရန်"}</button>
        {loading && <button type="button" className="btn btn-ghost" onClick={() => { loadController.current?.abort(); setLoading(false); }}>{en ? "Cancel" : "ရပ်တန့်ရန်"}</button>}
        {deleting && <button type="button" className="btn btn-ghost" onClick={() => { deleteController.current?.abort(); setDeleting(null); }}>{en ? "Cancel delete" : "ဖျက်မှုရပ်ရန်"}</button>}
      </div>
      {loading ? <div className="panel"><NeonLoading variant="agent" label={en ? "Loading saved results..." : "မှတ်တမ်းများ ဖတ်နေသည်..."} caption={en ? "Syncing your saved creator work" : "သိမ်းဆည်းထားသော Creator မှတ်တမ်းများကို ဖတ်နေပါသည်"} /></div>
        : filtered.length === 0 ? <div className="panel py-10 text-center text-sm text-muted-foreground">{items.length ? (en ? "No saved results match your search." : "ရှာဖွေမှုနှင့် ကိုက်ညီသော မှတ်တမ်း မရှိပါ။") : (en ? "No saved results yet. Use the Save button below an AI result to keep it here." : "သိမ်းထားသော ရလဒ် မရှိသေးပါ။ AI ရလဒ်တစ်ခုချင်းစီအောက်ရှိ သိမ်းရန် ခလုတ်ကို အသုံးပြုပါ။")}</div>
        : <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((item) => (
            <article key={item.id} className="panel space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-primary">{getDisplayTitle(item.game, en)}</p>
                  {item.created_at && <p className="mt-1 text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p>}
                </div>
                <button type="button" className="btn btn-ghost p-2 text-muted-foreground hover:text-destructive" aria-label={en ? "Delete saved result" : "မှတ်တမ်းဖျက်ရန်"} title={en ? "Delete" : "ဖျက်ရန်"} disabled={deleting === item.id} onClick={() => void remove(item.id)}><Trash2 className="h-4 w-4" /></button>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-7">{item.idea}</p>
            </article>
          ))}
        </div>}
      <p className="text-xs text-muted-foreground">{en ? "This page shows AI results saved to your account database. You can only view and delete records associated with your account." : "ဤစာမျက်နှာတွင် အကောင့် Database ထဲ သိမ်းထားသော AI ရလဒ်များကို ပြသထားပါသည်။ သင့်အကောင့်နှင့် သက်ဆိုင်သော မှတ်တမ်းများကိုသာ ဖတ်ရှု၊ ဖျက်နိုင်ပါသည်။"}</p>
    </div>
  );
}
