import { useEffect, useState } from "react";
import { ImagePlus, RotateCcw, Save, Sparkles, Trash2 } from "lucide-react";
import { NeonLoading } from "./NeonLoading";
import { toast } from "sonner";
import { CREATOR_PREFERENCES_KEY } from "@/lib/creator-preferences";

type BackgroundPrefs = { backgroundPreset: string; backgroundDim: number; hasBackgroundImage: boolean };
type StoredImage = { blob: Blob; name: string };
const DB_NAME = "bgc-appearance-assets";
const STORE = "backgrounds";
const DB_VERSION = 1;
const presets = [
  { id: "arena", label: "Neon Arena", labelMy: "Neon ကွင်း", css: "radial-gradient(ellipse 55% 45% at 12% 12%,rgba(0,230,190,.25),transparent 72%),radial-gradient(ellipse 55% 55% at 90% 8%,rgba(90,65,255,.32),transparent 70%),radial-gradient(ellipse 45% 50% at 72% 92%,rgba(0,125,220,.22),transparent 70%),linear-gradient(135deg,#050b18 0%,#10172b 48%,#071522 100%)" },
  { id: "nebula", label: "Deep Nebula", labelMy: "နက်ရှိုင်းသော Nebula", css: "radial-gradient(ellipse at 20% 20%,rgba(132,50,220,.42),transparent 42%),radial-gradient(ellipse at 80% 35%,rgba(20,105,190,.34),transparent 46%),radial-gradient(ellipse at 50% 100%,rgba(210,60,145,.16),transparent 48%),linear-gradient(135deg,#090817,#11152b 55%,#090f20)" },
  { id: "matrix", label: "Cyber Matrix", labelMy: "Cyber Matrix", css: "repeating-linear-gradient(115deg,rgba(30,220,150,.045) 0 1px,transparent 1px 44px),radial-gradient(ellipse at 75% 15%,rgba(0,190,130,.28),transparent 48%),radial-gradient(ellipse at 15% 85%,rgba(0,110,160,.25),transparent 48%),linear-gradient(140deg,#04130f,#071d20 55%,#07121d)" },
  { id: "ember", label: "Crimson Rift", labelMy: "အနီရောင် Rift", css: "radial-gradient(ellipse at 82% 12%,rgba(245,85,65,.35),transparent 46%),radial-gradient(ellipse at 10% 80%,rgba(145,35,85,.34),transparent 50%),radial-gradient(ellipse at 50% 50%,rgba(110,45,135,.13),transparent 65%),linear-gradient(135deg,#160b18,#24121f 54%,#0d1424)" },
  { id: "ice", label: "Arctic Pulse", labelMy: "ရေခဲ Pulse", css: "radial-gradient(ellipse at 15% 10%,rgba(40,190,255,.32),transparent 46%),radial-gradient(ellipse at 88% 80%,rgba(75,90,230,.3),transparent 48%),repeating-linear-gradient(35deg,rgba(180,230,255,.025) 0 1px,transparent 1px 38px),linear-gradient(135deg,#061321,#10243a 55%,#0a1428)" },
  { id: "stealth", label: "Stealth Black", labelMy: "အမှောင် Black", css: "radial-gradient(ellipse at 50% -10%,rgba(150,170,190,.18),transparent 50%),radial-gradient(ellipse at 100% 100%,rgba(65,90,120,.2),transparent 48%),linear-gradient(145deg,#080b11,#151a23 55%,#080d15)" },
];
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function storeImage(file: Blob | null) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    if (file) store.put({ blob: file, name: file instanceof File ? file.name : "background" } satisfies StoredImage, "custom");
    else store.delete("custom");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
async function readImage(): Promise<Blob | null> {
  const db = await openDb();
  const result = await new Promise<StoredImage | undefined>((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get("custom");
    request.onsuccess = () => resolve(request.result as StoredImage | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result?.blob ?? null;
}
let appliedImageUrl = "";
export async function applySavedGlobalBackground() {
  const prefs = (() => { try { return JSON.parse(localStorage.getItem(CREATOR_PREFERENCES_KEY) ?? "{}") as Partial<BackgroundPrefs>; } catch { return {}; } })();
  const preset = presets.find((item) => item.id === prefs.backgroundPreset) ?? presets[0];
  const dim = Number.isFinite(prefs.backgroundDim) ? Math.max(0, Math.min(0.7, prefs.backgroundDim as number)) : 0.12;
  let imageUrl = "";
  if (prefs.hasBackgroundImage) {
    try { const blob = await readImage(); if (blob) imageUrl = URL.createObjectURL(blob); } catch { /* Fall back to preset if storage is unavailable. */ }
  }
  if (appliedImageUrl && appliedImageUrl !== imageUrl) URL.revokeObjectURL(appliedImageUrl);
  appliedImageUrl = imageUrl;
  const background = imageUrl ? `url("${imageUrl}")` : preset.css;
  const lightMode = document.documentElement.dataset["theme"] === "light";
  const overlayColor = lightMode ? `rgba(255,255,255,${dim})` : `rgba(4,8,18,${dim})`;
  document.body.style.backgroundImage = `linear-gradient(${overlayColor},${overlayColor}), ${background}`;
  document.body.style.backgroundAttachment = "fixed";
  document.body.style.backgroundSize = imageUrl ? "cover" : "cover";
  document.body.style.backgroundPosition = "center";
}
function readPrefs(): BackgroundPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(CREATOR_PREFERENCES_KEY) ?? "{}");
    return { backgroundPreset: raw.backgroundPreset ?? "arena", backgroundDim: raw.backgroundDim ?? 0.12, hasBackgroundImage: Boolean(raw.hasBackgroundImage) };
  } catch { return { backgroundPreset: "arena", backgroundDim: 0.12, hasBackgroundImage: false }; }
}
export function GlobalBackgroundSettings({ language = "my" }: { language?: "my" | "en" }) {
  const [draft, setDraft] = useState<BackgroundPrefs>({ backgroundPreset: "arena", backgroundDim: 0.12, hasBackgroundImage: false });
  const [file, setFile] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileName, setFileName] = useState("");
  const [hasSavedImage, setHasSavedImage] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const en = language === "en";
  useEffect(() => {
    setDraft(readPrefs());
    void readImage().then((blob) => { if (blob) setHasSavedImage(true); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    let objectUrl = "";
    let active = true;
    const loadPreview = async () => {
      const blob = file ?? (draft.hasBackgroundImage ? await readImage().catch(() => null) : null);
      if (!blob || !active) { setPreviewUrl(""); return; }
      objectUrl = URL.createObjectURL(blob);
      setPreviewUrl(objectUrl);
    };
    void loadPreview();
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [file, draft.hasBackgroundImage]);
  const chooseFile = (next?: File) => {
    if (!next) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(next.type)) {
      toast.error(en ? "Choose a JPG, PNG, WEBP, or AVIF image." : "JPG, PNG, WEBP သို့မဟုတ် AVIF ပုံကို ရွေးပါ။");
      return;
    }
    if (next.size > 15 * 1024 * 1024) {
      toast.error(en ? "Image must be 15 MB or smaller." : "ပုံဖိုင်သည် 15 MB ထက် မကြီးရပါ။");
      return;
    }
    setFile(next); setFileName(next.name); setRemoveImage(false);
    setDraft((current) => ({ ...current, hasBackgroundImage: true }));
  };
  const save = async () => {
    setSaving(true);
    try {
      if (file) await storeImage(file);
      else if (removeImage) await storeImage(null);
      const current = JSON.parse(localStorage.getItem(CREATOR_PREFERENCES_KEY) ?? "{}");
      const next = { ...current, ...draft, hasBackgroundImage: file ? true : removeImage ? false : draft.hasBackgroundImage };
      localStorage.setItem(CREATOR_PREFERENCES_KEY, JSON.stringify(next));
      setDraft({ backgroundPreset: next.backgroundPreset, backgroundDim: next.backgroundDim, hasBackgroundImage: next.hasBackgroundImage });
      setFile(null); setRemoveImage(false);
      await applySavedGlobalBackground();
      window.dispatchEvent(new CustomEvent("bgc:preferences-updated", { detail: next }));
      toast.success(en ? "Appearance saved." : "အသွင်အပြင်ကို သိမ်းဆည်းပြီးပါပြီ။");
    } catch {
      toast.error(en ? "Could not save. Check browser storage space and try again." : "သိမ်းဆည်း၍ မရပါ။ Browser Storage နေရာလွတ်ကို စစ်ဆေးပြီး ပြန်ကြိုးစားပါ။");
    } finally { setSaving(false); }
  };
  const reset = () => { setDraft({ backgroundPreset: "arena", backgroundDim: 0.12, hasBackgroundImage: false }); setFile(null); setRemoveImage(false); };
  const previewBackground = draft.hasBackgroundImage && previewUrl ? `url("${previewUrl}")` : (presets.find((item) => item.id === draft.backgroundPreset)?.css ?? presets[0].css);
  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div>
        <h3 className="font-semibold">{en ? "Website background" : "Website နောက်ခံပုံ"}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{en ? "Applies across every page. Changes take effect after Save." : "Website စာမျက်နှာအားလုံးတွင် သက်ရောက်ပါမည်။ သိမ်းရန် နှိပ်ပြီးမှ ပြောင်းလဲပါမည်။"}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {presets.map((item) => (
          <button key={item.id} type="button" aria-pressed={!draft.hasBackgroundImage && draft.backgroundPreset === item.id} onClick={() => { setDraft((p) => ({ ...p, backgroundPreset: item.id, hasBackgroundImage: false })); setFile(null); }} className={`min-h-11 overflow-hidden rounded-xl border-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${!draft.hasBackgroundImage && draft.backgroundPreset === item.id ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/50"}`}>
            <span className="block h-20" style={{ backgroundImage: item.css }} />
            <span className="block px-2 py-2 text-xs font-semibold">{en ? item.label : item.labelMy}</span>
          </button>
        ))}
      </div>
      <div className="space-y-2">
        <label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 border-primary/40 bg-primary/5 px-4 py-4 text-sm font-semibold hover:bg-primary/10">
          <ImagePlus className="h-4 w-4 text-primary" />{en ? "Choose custom image · up to 15 MB" : "ကိုယ်ပိုင်ပုံ ရွေးရန် · 15 MB အထိ"}
          <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => chooseFile(e.target.files?.[0])} />
        </label>
        {(fileName || hasSavedImage) && <p className="text-xs text-muted-foreground">{en ? "Selected:" : "ရွေးထားသောဖိုင်:"} {fileName || (en ? "Custom background image" : "ကိုယ်ပိုင် နောက်ခံပုံ")}</p>}
        <p className="text-xs text-muted-foreground">{en ? "Supported: JPG, PNG, WEBP, AVIF. Stored in this browser using IndexedDB." : "JPG, PNG, WEBP, AVIF ဖိုင်များကို လက်ခံပြီး ဤ Browser ၏ IndexedDB ထဲတွင် သိမ်းဆည်းပါမည်။"}</p>
      </div>
      <div className="space-y-2">
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="relative h-32 sm:h-40" style={{ backgroundImage: `linear-gradient(rgba(4,8,18,${draft.backgroundDim}),rgba(4,8,18,${draft.backgroundDim})), ${previewBackground}`, backgroundSize: "cover", backgroundPosition: "center" }}>
            <div className="absolute inset-0 grid place-items-center bg-black/10">
              <span className="rounded-lg border border-white/30 bg-black/25 px-3 py-1.5 text-sm font-semibold text-white">{en ? "Background preview" : "နောက်ခံ Preview"}</span>
            </div>
          </div>
        </div>
        <label className="block space-y-2 text-sm">
          <span className="flex justify-between"><span>{en ? "Overlay strength (lower = clearer)" : "Overlay အား (နည်းလေ နောက်ခံပိုကြည်လေ)"}</span><span className="text-muted-foreground">{Math.round(draft.backgroundDim * 100)}%</span></span>
          <input className="h-11 w-full accent-[var(--primary)]" type="range" min="0" max="70" step="5" value={Math.round(draft.backgroundDim * 100)} onChange={(e) => setDraft((p) => ({ ...p, backgroundDim: Number(e.target.value) / 100 }))} />
          <span className="flex justify-between text-xs text-muted-foreground"><span>{en ? "Clear" : "ပိုကြည်"}</span><span>{en ? "More overlay" : "Overlay ပိုများ"}</span></span>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary settings-action-btn" disabled={saving} onClick={() => void save()}>{saving ? <NeonLoading compact label={en ? "Saving..." : "သိမ်းနေသည်…"} /> : <Save className="h-4 w-4" />}{en ? "Save" : "သိမ်းရန်"}</button>
        <button type="button" className="btn btn-ghost settings-action-btn" disabled={saving} onClick={reset}><RotateCcw className="h-4 w-4" />{en ? "Reset draft" : "မူလအတိုင်း ပြန်ထားရန်"}</button>
        {draft.hasBackgroundImage && <button type="button" className="btn btn-ghost settings-action-btn" disabled={saving} onClick={() => { setDraft((p) => ({ ...p, hasBackgroundImage: false })); setFile(null); setRemoveImage(true); setFileName(""); setHasSavedImage(false); }}><Trash2 className="h-4 w-4" />{en ? "Remove image" : "ပုံဖယ်ရှားရန်"}</button>}
      </div>
    </div>
  );
}
