import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/auth")({
  head: () => seo("အကောင့်ဝင်ရန်", "MY GAMING AI AGENT သို့ အကောင့်ဝင်ပါ သို့မဟုတ် အကောင့်သစ်ဖွင့်ပါ"),
  component: Page,
});

function Page() {
  const nav = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    if (mode === "up") {
      const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: window.location.origin, data: { display_name: name } } });
      if (error) setMsg({ ok: false, t: error.message });
      else if (!data.session) setMsg({ ok: true, t: "အကောင့်ဖွင့်ပြီးပါပြီ။ အတည်ပြုရန် Email ကို စစ်ပါ။" });
      else nav({ to: "/account" });
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
      if (error) setMsg({ ok: false, t: "Email သို့မဟုတ် စကားဝှက် မှားနေပါသည်" });
      else nav({ to: "/account" });
    }
    setBusy(false);
  };
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title={mode === "in" ? "အကောင့်ဝင်ရန်" : "အကောင့်သစ် ဖွင့်ရန်"} desc="သင့်ဗီဒီယိုနှင့် ရလဒ်များကို သင်တစ်ယောက်တည်းသာ ကြည့်နိုင်ပါသည်။" />
      <form onSubmit={submit} className="panel space-y-3">
        {mode === "up" && <label className="block text-sm">အမည်<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} /></label>}
        <label className="block text-sm">Email<input type="email" required className="field mt-1" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block text-sm">စကားဝှက် (အနည်းဆုံး ၆ လုံး)<input type="password" required minLength={6} className="field mt-1" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {msg && <p className={`text-sm ${msg.ok ? "text-success" : "text-destructive"}`}>{msg.t}</p>}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" />ခဏစောင့်ပါ...</> : mode === "in" ? "ဝင်ရန်" : "အကောင့်ဖွင့်ရန်"}</button>
        <button type="button" className="w-full text-sm text-accent" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "အကောင့်မရှိသေးဘူးလား? အကောင့်ဖွင့်ပါ" : "အကောင့်ရှိပြီးသားလား? ဝင်ပါ"}
        </button>
      </form>
    </div>
  );
}
