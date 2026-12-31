import { CREATOR_PREFERENCES_KEY } from "@/lib/creator-preferences";

export type BackgroundPrefs = { backgroundPreset: string; backgroundDim: number; hasBackgroundImage: boolean };
type StoredImage = { blob: Blob; name: string };
const DB_NAME = "bgc-appearance-assets";
const STORE = "backgrounds";
const DB_VERSION = 1;
export const backgroundPresets = [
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
export async function storeImage(file: Blob | null) {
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
export async function readImage(): Promise<Blob | null> {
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
  const preset = backgroundPresets.find((item) => item.id === prefs.backgroundPreset) ?? backgroundPresets[0];
  const dim = Number.isFinite(prefs.backgroundDim) ? Math.max(0, Math.min(0.7, prefs.backgroundDim as number)) : 0.12;
  let imageUrl = "";
  if (prefs.hasBackgroundImage) {
    try { const blob = await readImage(); if (blob) imageUrl = URL.createObjectURL(blob); } catch { /* Fall back to preset if storage is unavailable. */ }
  }
  if (appliedImageUrl && appliedImageUrl !== imageUrl) URL.revokeObjectURL(appliedImageUrl);
  appliedImageUrl = imageUrl;
  const background = imageUrl ? `url("${imageUrl}")` : preset.css;
  const lightMode = document.documentElement.dataset.theme === "light";
  const overlayColor = lightMode ? `rgba(255,255,255,${dim})` : `rgba(4,8,18,${dim})`;
  document.body.style.backgroundImage = `linear-gradient(${overlayColor},${overlayColor}), ${background}`;
  document.body.style.backgroundAttachment = "fixed";
  document.body.style.backgroundSize = imageUrl ? "cover" : "cover";
  document.body.style.backgroundPosition = "center";
}
