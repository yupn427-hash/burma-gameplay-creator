import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, NeonLoading } from "@/components/app/ui";
import { seo } from "@/components/app/ui-helpers";
import { getCreatorPreferences, setPreferredLanguage } from "@/lib/creator-preferences";

export const Route = createFileRoute("/auth")({
  head: () => seo("အကောင့်ဝင်ရန် | Sign in", "MY GAMING AI AGENT — Sign in or create an account."),
  component: Page,
});

const copy = {
  my: {
    signIn: "အကောင့်ဝင်ရန်",
    signUp: "အကောင့်သစ် ဖွင့်ရန်",
    description: "သင့်ဗီဒီယိုနှင့် ရလဒ်များကို သင့်အကောင့်မှတစ်ဆင့်သာ ဝင်ရောက်ကြည့်ရှုနိုင်ပါသည်။",
    name: "အမည် (မဖြည့်လည်း ရပါသည်)",
    namePlaceholder: "သင့်အမည်",
    email: "Email",
    password: "စကားဝှက် (အနည်းဆုံး ၆ လုံး)",
    confirmPassword: "စကားဝှက် အတည်ပြုရန်",
    termsLead: " ကို ဖတ်ရှုပြီး သဘောတူပါသည်။",
    terms: "စည်းကမ်းချက်များ",
    privacy: "ကိုယ်ရေးလုံခြုံမှု မူဝါဒ",
    wait: "ခဏစောင့်ပါ...",
    submitIn: "ဝင်ရန်",
    submitUp: "အကောင့်ဖွင့်ရန်",
    switchToUp: "အကောင့်မရှိသေးဘူးလား? အကောင့်ဖွင့်ပါ",
    switchToIn: "အကောင့်ရှိပြီးသားလား? ဝင်ပါ",
    emailRequired: "Email လိပ်စာ ထည့်ပေးပါ။",
    passwordShort: "စကားဝှက် အနည်းဆုံး ၆ လုံး ရှိရပါမည်။",
    passwordMismatch: "စကားဝှက် နှစ်ခု မတူညီပါ။ ပြန်စစ်ပေးပါ။",
    consentRequired: "ဆက်လက်ရန် စည်းကမ်းချက်များနှင့် ကိုယ်ရေးလုံခြုံမှု မူဝါဒကို သဘောတူပေးပါ။",
    signupError: "အကောင့်ဖွင့်မရပါ။ Email မှန်ကန်မှုနှင့် စကားဝှက်လိုအပ်ချက်ကို စစ်ပြီး ထပ်ကြိုးစားပါ။",
    confirmEmail: "အကောင့်ဖွင့်ရန် တောင်းဆိုမှု အောင်မြင်ပါပြီ။ Email ထဲရှိ အတည်ပြုလင့်ခ်ကို ဖွင့်ပြီးမှ အကောင့်ဝင်ပါ။ Spam/Junk ဖိုလ်ဒါကိုလည်း စစ်ပါ။",
    loginError: "Email သို့မဟုတ် စကားဝှက် မမှန်ပါ။ ပြန်စစ်ပြီး ထပ်ကြိုးစားပါ။",
    networkError: "ချိတ်ဆက်မှု အဆင်မပြေပါ။ အင်တာနက်ကို စစ်ပြီး ထပ်ကြိုးစားပါ။",
    show: "စကားဝှက် ပြရန်",
    hide: "စကားဝှက် ဖျောက်ရန်",
  },
  en: {
    signIn: "Sign in",
    signUp: "Create an account",
    description: "Your videos and saved results are accessible through your account.",
    name: "Name (optional)",
    namePlaceholder: "Your name",
    email: "Email address",
    password: "Password (at least 6 characters)",
    confirmPassword: "Confirm password",
    termsLead: " and agree to them.",
    terms: "Terms of Use",
    privacy: "Privacy Policy",
    wait: "Please wait...",
    submitIn: "Sign in",
    submitUp: "Create account",
    switchToUp: "Don't have an account? Sign up",
    switchToIn: "Already have an account? Sign in",
    emailRequired: "Please enter your email address.",
    passwordShort: "Your password must be at least 6 characters long.",
    passwordMismatch: "The passwords do not match. Please check them.",
    consentRequired: "Please accept the Terms of Use and Privacy Policy to continue.",
    signupError: "We couldn't create your account. Check your email address and password requirements, then try again.",
    confirmEmail: "Your sign-up request was successful. Open the confirmation link sent to your email before signing in. Also check your Spam or Junk folder.",
    loginError: "Incorrect email address or password. Please check and try again.",
    networkError: "Connection failed. Check your internet connection and try again.",
    show: "Show password",
    hide: "Hide password",
  },
};

function Page() {
  const nav = useNavigate();
  const [language, setLanguage] = useState<"my" | "en">(() => getCreatorPreferences().language);
  const t = copy[language];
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
      setMsg({ ok: false, t: t.emailRequired });
      return;
    }
    if (mode === "up") {
      if (pw.length < 6) {
        setMsg({ ok: false, t: t.passwordShort });
        return;
      }
      if (pw !== confirmPw) {
        setMsg({ ok: false, t: t.passwordMismatch });
        return;
      }
      if (!accepted) {
        setMsg({ ok: false, t: t.consentRequired });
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
          setMsg({ ok: false, t: t.signupError });
        } else if (!data.session) {
          setMsg({ ok: true, t: t.confirmEmail });
        } else {
          await nav({ to: "/account" });
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password: pw });
        if (error) {
          setMsg({ ok: false, t: t.loginError });
        } else {
          await nav({ to: "/account" });
        }
      }
    } catch {
      setMsg({ ok: false, t: t.networkError });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-3 flex justify-end">
        <div className="flex rounded-lg border border-border p-1" aria-label="Choose language">
          <button type="button" onClick={() => { setPreferredLanguage("my"); setLanguage("my"); }} aria-pressed={language === "my"} className={`rounded-md px-3 py-2 text-sm ${language === "my" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>မြန်မာ</button>
          <button type="button" onClick={() => { setPreferredLanguage("en"); setLanguage("en"); }} aria-pressed={language === "en"} className={`rounded-md px-3 py-2 text-sm ${language === "en" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>English</button>
        </div>
      </div>
      <PageHeader title={mode === "in" ? t.signIn : t.signUp} desc={t.description} />
      <form onSubmit={submit} className="panel space-y-3">
        {mode === "up" && (
          <label className="block text-sm">
            {t.name}
            <input
              className="field mt-1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoComplete="name"
              placeholder={t.namePlaceholder}
            />
          </label>
        )}
        <label className="block text-sm">
          {t.email}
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
          {t.password}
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
              aria-label={showPassword ? t.hide : t.show}
              title={showPassword ? t.hide : t.show}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </span>
        </label>
        {mode === "up" && (
          <>
            <label className="block text-sm">
              {t.confirmPassword}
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
                <Link to="/terms" className="text-accent underline">{t.terms}</Link>
                {" & "}
                <Link to="/privacy" className="text-accent underline">{t.privacy}</Link>
                {t.termsLead}
              </span>
            </label>
          </>
        )}
        {msg && (
          <p role="status" aria-live="polite" className={`text-sm ${msg.ok ? "text-success" : "text-destructive"}`}>
            {msg.t}
          </p>
        )}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>
          {busy ? <NeonLoading compact label={t.wait} /> : mode === "in" ? t.submitIn : t.submitUp}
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
          {mode === "in" ? t.switchToUp : t.switchToIn}
        </button>
      </form>
    </div>
  );
}
