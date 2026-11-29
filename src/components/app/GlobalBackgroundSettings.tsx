import { useEffect, useState } from "react";
import { ImagePlus, RotateCcw, Sparkles } from "lucide-react";
import { getCreatorPreferences, CREATOR_PREFERENCES_KEY } from "@/lib/creator-preferences";

type BackgroundPrefs = {
  backgroundPreset?: string;
  backgroundImage?: string;
  backgroundDim?: number;
};
const presets = [
  { id: "aurora", label: "Aurora", image: "radial-gradient(ellipse at 15% 10%, rgba(22,120,130,.42), transparent 42%), radial-gradient(ellipse at 85% 15%, rgba(92,55,160,.34), transparent 45%), linear-gradient(145deg,#071321,#101b31 55%,#101b27)" },
  { id: "violet", label: "Cyber Violet", image: "radial-gradient(ellipse at 80% 10%, rgba(130,70,220,.42), transparent 45%), radial-gradient(ellipse at 10% 90%, rgba(20,90,150,.3), transparent 45%), linear-gradient(145deg,#100b20,#17152e 55%,#081522)" },
  { id: "ember", label: "Ember", image: "radial-gradient(ellipse at 80% 0%, rgba(200,90,35,.3), transparent 45%), radial-gradient(ellipse at 0% 90%, rgba(120,45,65,.3), transparent 45%), linear-gradient(145deg,#171018,#241820 55%,#101723)" },
  { id: "minimal", label: "Midnight", image: "linear-gradient(145deg,#080d16,#111827 55%,#0b1420)" },
];
const KEY = CREATOR_PREFERENCES_KEY;
function readBg(): BackgroundPrefs {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as BackgroundPrefs; } catch { return {}; }
}
function applyBg(p: BackgroundPrefs) {
  const root = document.documentElement;
  const preset = presets.find((item) => item.id === p.backgroundPreset) ?? presets[0];
  const image = p.backgroundImage ? `url("${p.backgroundImage}")` : preset.image;
  const dim = Math.max(0, Math.min(0.8, p.backgroundDim ?? 0.38));
  document.body.style.backgroundImage = `linear-gradient(rgba(5,10,20,${dim}), rgba(5,10,20,${dim})), ${image}`;
  document.body.style.backgroundAttachment = "fixed";
  document.body.style.backgroundSize = "cover";
  document.body.style.backgroundPosition = "center";
  root.dataset.customBackground = p.backgroundImage ? "image" : preset.id;
}
export function GlobalBackgroundSettings() {
  const [prefs, setPrefs] = useState<BackgroundPrefs>({ backgroundPreset: "aurora", backgroundImage: "", backgroundDim: 0.38 });
  const [language, setLanguage] = useState<"my" | "en">("my");
  useEffect(() => {
    const full = getCreatorPreferences();
    const stored = readBg();
    setLanguage(full.language);
    setPrefs({ backgroundPreset: stored.backgroundPreset ?? "aurora", backgroundImage: stored.backgroundImage ?? "", backgroundDim: stored.backgroundDim ?? 0.38 });
    applyBg(stored);
    const sync = () => { const storedNow = readBg(); setLanguage(getCreatorPreferences().language); setPrefs({ backgroundPreset: storedNow.backgroundPreset ?? "aurora", backgroundImage: storedNow.backgroundImage ?? "", backgroundDim: storedNow.backgroundDim ?? 0.38 }); applyBg(storedNow); };
    window.addEventListener("bgc:preferences-updated", sync);
    return () => window.removeEventListener("bgc:preferences-updated", sync);
  }, []);
  const en = language === "en";
  const save = (next: BackgroundPrefs) => {
    const current = getCreatorPreferences();
    const merged = { ...current, ...readBg(), ...next };
    localStorage.setItem(KEY, JSON.stringify(merged));
    setPrefs({ backgroundPreset: merged.backgroundPreset ?? "aurora", backgroundImage: merged.backgroundImage ?? "", backgroundDim: merged.backgroundDim ?? 0.38 });
    applyBg(merged);
    window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: merged }));
  };
  const upload = (file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) { window.alert(en ? "Choose a JPG, PNG, WEBP, or AVIF image." : "JPG, PNG, WEBP သို့မဟုတ် AVIF ပုံကို ရွေးပါ။"); return; }
    if (file.size > 1_200_000) { window.alert(en ? "Please use an image smaller than 1.2 MB." : "1.2 MB အောက်ရှိသော ပုံကို အသုံးပြုပါ။"); return; }
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") save({ backgroundImage: reader.result }); };
    reader.readAsDataURL(file);
  };
  const reset = () => save({ backgroundPreset: "aurora", backgroundImage: "", backgroundDim: 0.38 });
  return (
    <section className="panel space-y-4">
      <div className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /><h2 className="font-semibold">{en ? "Website Background" : "Website နောက်ခံပုံ"}</h2></div>
      <p className="text-sm text-muted-foreground">{en ? "Choose a background for every page. Your choice is saved in this browser." : "Website စာမျက်နှာအားလုံးအတွက် နောက်ခံကို ရွေးချယ်ပါ။ ဤ Browser ထဲတွင် အလိုအလျောက် သိမ်းဆည်းပါမည်။"}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {presets.map((item) => (
          <button key={item.id} type="button" onClick={() => save({ backgroundPreset: item.id, backgroundImage: "" })} className={`overflow-hidden rounded-xl border-2 text-left transition ${!prefs.backgroundImage && prefs.backgroundPreset === item.id ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
            <span className="block h-16 w-full" style={{ backgroundImage: item.image }} />
            <span className="block px-2 py-2 text-xs font-semibold">{item.label}</span>
          </button>
        ))}
      </div>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 text-sm font-semibold hover:bg-primary/10">
        <ImagePlus className="h-4 w-4 text-primary" />{en ? "Upload custom image (JPG, PNG, WEBP · max 1.2 MB)" : "ကိုယ်ပိုင်ပုံ Upload လုပ်ရန် (JPG, PNG, WEBP · 1.2 MB အထိ)"}
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => upload(e.target.files?.[0])} />
      </label>
      {prefs.backgroundImage && <p className="text-xs text-success">{en ? "Custom image is active." : "ကိုယ်ပိုင်နောက်ခံပုံကို အသုံးပြုနေပါသည်။"}</p>}
      <label className="block space-y-2 text-sm">
        <span className="flex justify-between"><span>{en ? "Dark overlay" : "အမှောင် Overlay"}</span><span className="text-muted-foreground">{Math.round((prefs.backgroundDim ?? 0.38) * 100)}%</span></span>
        <input className="w-full accent-[var(--primary)]" type="range" min="0" max="80" step="5" value={Math.round((prefs.backgroundDim ?? 0.38) * 100)} onChange={(e) => save({ backgroundDim: Number(e.target.value) / 100 })} />
      </label>
      <button type="button" className="btn btn-ghost" onClick={reset}><RotateCcw className="h-4 w-4" />{en ? "Reset background" : "နောက်ခံပုံ မူလအတိုင်းပြန်ထားရန်"}</button>
    </section>
  );
}
