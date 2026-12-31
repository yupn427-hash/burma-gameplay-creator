import type { ReadyScript } from "@/lib/voiceover-ready-scripts";

export function ReadyScriptsPanel({ en, loading, scripts, disabled, onApply }: {
  en: boolean;
  loading: boolean;
  scripts: ReadyScript[];
  disabled: boolean;
  onApply: (script: ReadyScript) => void;
}) {
  return (
    <>
      {loading && <div className="space-y-2" aria-busy="true"><div className="skeleton h-20 w-full" /><p role="status" className="text-xs text-muted-foreground">{en ? "Preparing 3 ready-to-use scripts…" : "အသင့်သုံး Script ၃ ခု ပြင်ဆင်နေပါတယ်…"}</p></div>}
      {scripts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold">{en ? "Ready-to-use scripts (no AI needed)" : "အသင့်သုံး Script ၃ ခု (AI မလို)"}</p>
          {scripts.map((ready) => (
            <div key={ready.id} className="rounded-2xl border border-border bg-secondary/20 p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold">{en ? ready.titleEn : ready.titleMy}</span>
                <button type="button" disabled={disabled} onClick={() => onApply(ready)} className="btn btn-primary min-h-11 px-4 py-2 text-xs disabled:opacity-50">{en ? "Use this script" : "ဒီ Script သုံးမယ်"}</button>
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-6 text-muted-foreground">{ready.script}</p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
