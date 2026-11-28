import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => seo("ကျွန်ုပ်၏ အကောင့်", "ပရိုဖိုင်နှင့် သိမ်းထားသော ဒေတာများ"),
  component: Page,
});

function Page() {
  const navigate = useNavigate();
  const [p, setP] = useState({ display_name: "", channel_name: "" });
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      const { data, error } = await supabase.from("profiles").select("display_name, channel_name").eq("id", u.user!.id).maybeSingle();
      if (error) { setState("error"); return; }
      setP({ display_name: data?.display_name ?? "", channel_name: data?.channel_name ?? "" });
      const c: Record<string, number> = {};
      for (const t of ["gameplay_analyses", "saved_highlights", "content_ideas"] as const) {
        const { count } = await supabase.from(t).select("id", { count: "exact", head: true });
        c[t] = count ?? 0;
      }
      setCounts(c); setState("ready");
    })();
  }, []);
  const save = async () => {
    setSaving(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("profiles").update(p).eq("id", u.user!.id);
    setSaving(false);
    error ? toast.error("သိမ်း၍ မရပါ") : toast.success("ပရိုဖိုင် သိမ်းပြီးပါပြီ");
  };
  const signOut = async () => { await supabase.auth.signOut(); navigate({ to: "/auth", replace: true }); };
  if (state === "loading") return <div className="panel flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (state === "error") return <div className="panel text-destructive">ပရိုဖိုင် ဖတ်၍ မရပါ</div>;
  return (
    <div className="space-y-5">
      <PageHeader title="ကျွန်ုပ်၏ အကောင့်" desc="ဤဒေတာများကို သင်တစ်ယောက်တည်းသာ မြင်ရပါသည်။" />
      <div className="panel space-y-3">
        <label className="block text-sm">အမည်<input className="field mt-1" value={p.display_name} onChange={(e) => setP({ ...p, display_name: e.target.value })} /></label>
        <label className="block text-sm">ချန်နယ် အမည်<input className="field mt-1" value={p.channel_name} onChange={(e) => setP({ ...p, channel_name: e.target.value })} /></label>
        <div className="flex gap-2">
          <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "သိမ်းနေသည်..." : "သိမ်းရန်"}</button>
          <button className="btn btn-ghost" onClick={signOut}>ထွက်ရန်</button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[["gameplay_analyses", "ခွဲခြမ်းမှု မှတ်တမ်း"], ["saved_highlights", "Highlight"], ["content_ideas", "သိမ်းထားသော ရလဒ်"]].map(([k, l]) => (
          <div key={k} className="panel"><p className="text-xs text-muted-foreground">{l}</p><p className="font-display text-2xl font-bold text-primary">{counts[k!] ?? 0}</p></div>
        ))}
      </div>
    </div>
  );
}
