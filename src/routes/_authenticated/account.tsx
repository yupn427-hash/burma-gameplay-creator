import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Mail, UserCircle, LogOut, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, seo } from "@/components/app/ui";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => seo("ကျွန်ုပ်၏ အကောင့်", "ပရိုဖိုင်နှင့် သိမ်းထားသော ဒေတာများ"),
  component: Page,
});

type Profile = { display_name: string; channel_name: string };
type CountKey = "gameplay_analyses" | "saved_highlights" | "content_ideas";

function Page() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile>({ display_name: "", channel_name: "" });
  const [email, setEmail] = useState("");
  const [counts, setCounts] = useState<Record<CountKey, number | null>>({
    gameplay_analyses: null,
    saved_highlights: null,
    content_ideas: null,
  });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    const loadAccount = async () => {
      setState("loading");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (!active) return;
      if (authError || !authData.user) {
        await navigate({ to: "/auth", replace: true });
        return;
      }

      const user = authData.user;
      setEmail(user.email ?? "");
      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("display_name, channel_name")
        .eq("id", user.id)
        .maybeSingle();

      if (!active) return;
      if (profileError) {
        setErrorMessage("ပရိုဖိုင်အချက်အလက်ကို ဖတ်မရပါ။ အင်တာနက်ချိတ်ဆက်မှုကို စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။");
        setState("error");
        return;
      }

      setProfile({
        display_name: profileData?.display_name ?? (typeof user.user_metadata?.display_name === "string" ? user.user_metadata.display_name : ""),
        channel_name: profileData?.channel_name ?? "",
      });

      const tables: CountKey[] = ["gameplay_analyses", "saved_highlights", "content_ideas"];
      const results = await Promise.all(tables.map((table) =>
        supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", user.id)
      ));
      if (!active) return;

      const nextCounts = {} as Record<CountKey, number | null>;
      tables.forEach((table, index) => {
        nextCounts[table] = results[index].error ? null : results[index].count ?? 0;
      });
      setCounts(nextCounts);
      setState("ready");
    };

    void loadAccount().catch(() => {
      if (active) {
        setErrorMessage("အကောင့်အချက်အလက် ရယူရာတွင် အမှားဖြစ်နေပါသည်။ ပြန်လည်ကြိုးစားပါ။");
        setState("error");
      }
    });
    return () => { active = false; };
  }, [navigate]);

  const save = async () => {
    setSaving(true);
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setSaving(false);
      toast.error("အကောင့်ဝင်ထားမှု သက်တမ်းကုန်သွားပါပြီ။ ပြန်ဝင်ပါ။");
      await navigate({ to: "/auth", replace: true });
      return;
    }

    const { error } = await supabase.from("profiles").upsert({
      id: authData.user.id,
      display_name: profile.display_name.trim() || null,
      channel_name: profile.channel_name.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast.error("ပရိုဖိုင် သိမ်း၍ မရပါ။ ပြန်လည်ကြိုးစားပါ။");
    } else {
      setProfile((current) => ({
        display_name: current.display_name.trim(),
        channel_name: current.channel_name.trim(),
      }));
      toast.success("ပရိုဖိုင် သိမ်းပြီးပါပြီ");
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    setSigningOut(false);
    if (error) {
      toast.error("အကောင့်မှ ထွက်၍ မရပါ။ ပြန်လည်ကြိုးစားပါ။");
      return;
    }
    await navigate({ to: "/auth", replace: true });
  };

  if (state === "loading") {
    return <div className="panel flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }

  if (state === "error") {
    return (
      <div className="space-y-4">
        <PageHeader title="ကျွန်ုပ်၏ အကောင့်" desc="အကောင့်အချက်အလက်များ" />
        <div className="panel space-y-3">
          <p className="text-sm text-destructive">{errorMessage}</p>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>ပြန်လည်ကြိုးစားရန်</button>
        </div>
      </div>
    );
  }

  const statCards: { key: CountKey; label: string }[] = [
    { key: "gameplay_analyses", label: "ခွဲခြမ်းမှု မှတ်တမ်း" },
    { key: "saved_highlights", label: "သိမ်းထားသော Highlight" },
    { key: "content_ideas", label: "သိမ်းထားသော ရလဒ်" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="ကျွန်ုပ်၏ အကောင့်" desc="သင့်အကောင့်အချက်အလက်နှင့် ကိုယ်ပိုင်မှတ်တမ်းများကို စီမံပါ။" />

      <section className="panel space-y-4">
        <div className="flex items-center gap-2">
          <UserCircle className="h-5 w-5 text-primary" />
          <h2 className="font-semibold">ပရိုဖိုင် အချက်အလက်</h2>
        </div>
        <div className="rounded-lg bg-secondary/60 p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Mail className="h-4 w-4" /> အကောင့် Email</div>
          <p className="mt-1 break-all text-sm font-medium">{email || "Email မရှိပါ"}</p>
          <p className="mt-1 text-xs text-muted-foreground">Email ကို ဤနေရာမှ ပြောင်းလဲ၍ မရပါ။</p>
        </div>
        <label className="block text-sm">
          အမည်
          <input className="field mt-1" maxLength={80} value={profile.display_name} onChange={(event) => setProfile({ ...profile, display_name: event.target.value })} placeholder="သင့်အမည်" />
        </label>
        <label className="block text-sm">
          ချန်နယ် အမည်
          <input className="field mt-1" maxLength={80} value={profile.channel_name} onChange={(event) => setProfile({ ...profile, channel_name: event.target.value })} placeholder="ဥပမာ - My Gaming Channel" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <><Loader2 className="h-4 w-4 animate-spin" />သိမ်းနေသည်...</> : <><Save className="h-4 w-4" />ပြင်ဆင်ချက် သိမ်းရန်</>}
          </button>
          <button className="btn btn-ghost" onClick={signOut} disabled={signingOut}>
            {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            {signingOut ? "ထွက်နေသည်..." : "အကောင့်မှ ထွက်ရန်"}
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">ကျွန်ုပ်၏ မှတ်တမ်းများ</h2>
          <p className="mt-1 text-xs text-muted-foreground">သင့်အကောင့်နှင့် သက်ဆိုင်သော မှတ်တမ်းအရေအတွက်များသာ ဖော်ပြထားပါသည်။</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {statCards.map(({ key, label }) => (
            <div key={key} className="panel">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-1 font-display text-2xl font-bold text-primary">{counts[key] === null ? "—" : counts[key]}</p>
              {counts[key] === null && <p className="mt-1 text-xs text-muted-foreground">အချက်အလက် မရရှိပါ</p>}
            </div>
          ))}
        </div>
        <Link to="/saved" className="inline-flex text-sm font-medium text-primary underline underline-offset-4">သိမ်းထားသော ရလဒ်များကို ကြည့်ရန်</Link>
      </section>
    </div>
  );
}
