import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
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
  const [confirmPw, setConfirmPw] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setMsg({ ok: false, t: "Email လိပ်စာ ထည့်ပေးပါ။" });
      return;
    }
    if (mode === "up") {
      if (pw.length < 6) {
        setMsg({ ok: false, t: "စကားဝှက် အနည်းဆုံး ၆ လုံး ရှိရပါမည်။" });
        return;
      }
      if (pw !== confirmPw) {
        setMsg({ ok: false, t: "စကားဝှက် နှစ်ခု မတူညီပါ။ ပြန်စစ်ပေးပါ။" });
        return;
      }
      if (!accepted) {
        setMsg({ ok: false, t: "ဆက်လက်ရန် စည်းကမ်းချက်များနှင့် ကိုယ်ရေးလုံခြုံမှု မူဝါဒကို သဘောတူပေးပါ။" });
        return;
      }
    }

    setBusy(true);
    setMsg(null);
    try {
      if (mode === "up") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: pw,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: name.trim() },
          },
        });
        if (error) {
          setMsg({ ok: false, t: "အကောင့်ဖွင့်မရပါ။ Email မှန်ကန်မှုနှင့် စကားဝှက်လိုအပ်ချက်ကို စစ်ပြီး ထပ်ကြိုးစားပါ။" });
        } else if (!data.session) {
          setMsg({ ok: true, t: "အကောင့်ဖွင့်ရန် တောင်းဆိုမှု အောင်မြင်ပါပြီ။ Email ထဲရှိ အတည်ပြုလင့်ခ်ကို ဖွင့်ပြီးမှ အကောင့်ဝင်ပါ။ Spam/Junk ဖိုလ်ဒါကိုလည်း စစ်ပါ။" });
        } else {
          await nav({ to: "/account" });
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: pw });
        if (error) {
          setMsg({ ok: false, t: "Email သို့မဟုတ် စကားဝှက် မမှန်ပါ။ ပြန်စစ်ပြီး ထပ်ကြိုးစားပါ။" });
        } else {
          await nav({ to: "/account" });
        }
      }
    } catch {
      setMsg({ ok: false, t: "ချိတ်ဆက်မှု အဆင်မပြေပါ။ အင်တာနက်ကို စစ်ပြီး ထပ်ကြိုးစားပါ။" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <PageHeader
        title={mode === "in" ? "အကောင့်ဝင်ရန်" : "အကောင့်သစ် ဖွင့်ရန်"}
        desc="သင့်ဗီဒီယိုနှင့် ရလဒ်များကို သင့်အကောင့်မှတစ်ဆင့်သာ ဝင်ရောက်ကြည့်ရှုနိုင်ပါသည်။"
      />
      <form onSubmit={submit} className="panel space-y-3">
        {mode === "up" && (
          <label className="block text-sm">
            အမည် (မဖြည့်လည်း ရပါသည်)
            <input
              className="field mt-1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoComplete="name"
              placeholder="သင့်အမည်"
            />
          </label>
        )}
        <label className="block text-sm">
          Email
          <input
            type="email"
            required
            className="field mt-1"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={254}
            placeholder="name@example.com"
          />
        </label>
        <label className="block text-sm">
          စကားဝှက် (အနည်းဆုံး ၆ လုံး)
          <span className="relative mt-1 block">
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              className="field pr-11"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              autoComplete={mode === "up" ? "new-password" : "current-password"}
            />
            <button
              type="button"
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "စကားဝှက် ဖျောက်ရန်" : "စကားဝှက် ပြရန်"}
              title={showPassword ? "စကားဝှက် ဖျောက်ရန်" : "စကားဝှက် ပြရန်"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </span>
        </label>
        {mode === "up" && (
          <>
            <label className="block text-sm">
              စကားဝှက် အတည်ပြုရန်
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                className="field mt-1"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
                autoComplete="new-password"
              />
            </label>
            <label className="flex items-start gap-2 text-sm leading-6">
              <input
                type="checkbox"
                className="mt-1"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>
                <Link to="/terms" className="text-accent underline">စည်းကမ်းချက်များ</Link>
                {" နှင့် "}
                <Link to="/privacy" className="text-accent underline">ကိုယ်ရေးလုံခြုံမှု မူဝါဒ</Link>
                {" ကို ဖတ်ရှုပြီး သဘောတူပါသည်။"}
              </span>
            </label>
          </>
        )}
        {msg && (
          <p role="status" aria-live="polite" className={`text-sm ${msg.ok ? "text-success" : "text-destructive"}`}>
            {msg.t}
          </p>
        )}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? <><Loader2 className="h-4 w-4 animate-spin" />ခဏစောင့်ပါ...</> : mode === "in" ? "ဝင်ရန်" : "အကောင့်ဖွင့်ရန်"}
        </button>
        <button
          type="button"
          className="w-full text-sm text-accent"
          disabled={busy}
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setMsg(null);
            setConfirmPw("");
            setAccepted(false);
            setShowPassword(false);
          }}
        >
          {mode === "in" ? "အကောင့်မရှိသေးဘူးလား? အကောင့်ဖွင့်ပါ" : "အကောင့်ရှိပြီးသားလား? ဝင်ပါ"}
        </button>
      </form>
    </div>
  );
}
