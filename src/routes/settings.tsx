import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Brain } from "lucide-react";
import { PageHeader, seo } from "@/components/app/ui";

type Preferences = { language: "my" | "en"; game: string; tone: "funny" | "competitive" | "professional" | "friendly" };
const KEY = "bgc.creator.preferences.v1";
const defaults: Preferences = { language: "my", game: "", tone: "competitive" };
const readPreferences = (): Preferences => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Preferences>;
    const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(v as T) ? v as T : fallback;
    return {
      language: pick(raw.language, ["my", "en"] as const, defaults.language),
      game: typeof raw.game === "string" ? raw.game : defaults.game,
      tone: pick(raw.tone, ["funny", "competitive", "professional", "friendly"] as const, defaults.tone),
    };
  } catch { return defaults; }
};
const writePreferences = (next: Preferences): boolean => {
  try {
    const existing = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } })();
    localStorage.setItem(KEY, JSON.stringify({ ...existing, ...next }));
    return true;
  } catch { return false; }
};

export const Route = createFileRoute("/settings")({
  head: () => seo("ဆက်တင်", "Website language and AI preferences."),
  component: Page,
});

function Page() {
  const [prefs, setPrefs] = useState<Preferences>(defaults);
  const [gameDraft, setGameDraft] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(readPreferences());
  }, []);

  const savePreferences = (next: Preferences) => {
    setPrefs(next);
    const ok = writePreferences(next);
    window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next }));
    window.dispatchEvent(new Event("bgc-language-change"));
    if (ok) toast.success(next.language === "en" ? "Settings saved." : "ဆက်တင်များ သိမ်းပြီးပါပြီ");
    else toast.error(next.language === "en" ? "Could not save settings on this device." : "ဆက်တင် သိမ်း၍ မရပါ။");
  };
  const updatePref = <K extends keyof Preferences>(key: K, value: Preferences[K]) => savePreferences({ ...prefs, [key]: value });
  const saveGame = () => { if (gameDraft !== null && gameDraft !== prefs.game) { const next = { ...prefs, game: gameDraft }; setPrefs(next); writePreferences(next); window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next })); } setGameDraft(null); };

  const en = prefs.language === "en";
  return (
    <div className="space-y-5">
      <PageHeader title={en ? "Settings" : "ဆက်တင်"} desc={en ? "Manage website language and AI behaviour in one place." : "Website ဘာသာစကားနှင့် AI အပြုအမူကို တစ်နေရာတည်းမှ စီမံပါ။"} />

      <section className="panel space-y-4">
        <div className="flex items-center gap-3"><span className="section-icon-chip"><Brain className="h-5 w-5" /></span><h2 className="font-semibold">{en ? "Website & AI Preferences" : "Website နှင့် AI ဆက်တင်များ"}</h2></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">{en ? "Website Language" : "Website ဘာသာစကား"}<select className="field mt-1" value={prefs.language} onChange={e => updatePref("language", e.target.value as Preferences["language"])}><option value="my">မြန်မာဘာသာ</option><option value="en">English</option></select></label>
          <label className="text-sm">{en ? "Primary Game" : "အဓိကကစားသည့် Game"}<input className="field mt-1" maxLength={80} value={gameDraft ?? prefs.game} onChange={e => setGameDraft(e.target.value)} onBlur={saveGame} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} placeholder={en ? "e.g. Mobile Legends" : "ဥပမာ - Mobile Legends"} /></label>
          <label className="text-sm">{en ? "Content Tone" : "Content လေသံ"}<select className="field mt-1" value={prefs.tone} onChange={e => updatePref("tone", e.target.value as Preferences["tone"])}><option value="competitive">{en ? "Competitive" : "ယှဉ်ပြိုင်ဆန်သော"}</option><option value="funny">{en ? "Funny" : "ရယ်စရာ"}</option><option value="professional">{en ? "Professional" : "ပရော်ဖက်ရှင်နယ်"}</option><option value="friendly">{en ? "Friendly" : "ရင်းနှီးသော"}</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "This language applies across the website interface and is also used as the default response language for AI tools. Your game and tone preferences are reused where relevant." : "ဤဘာသာစကားကို Website တစ်ခုလုံးရှိ ခေါင်းစဉ်၊ Menu နှင့် စာသားများတွင် အသုံးပြုမည်ဖြစ်ပြီး AI Tools များ၏ ပုံသေဖြေဆိုဘာသာစကားလည်း ဖြစ်ပါသည်။ Game နှင့် Tone ကို သက်ဆိုင်ရာနေရာများတွင် အလိုအလျောက် ဖြည့်ပေးပါသည်။"}</p>
      </section>
    </div>
  );
}
