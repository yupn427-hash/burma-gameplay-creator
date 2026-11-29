import { useEffect, useState } from "react";
import { getAiUsage } from "@/lib/services";

type AiUsage = {
  used: number;
  remaining: number;
  dailyLimit: number;
  resetAt: string;
};

export function AiUsageMeter({ refreshKey }: { refreshKey?: string }) {
  const [usage, setUsage] = useState<AiUsage | null>(null);

  useEffect(() => {
    if (refreshKey === "loading") return;
    let active = true;
    getAiUsage()
      .then((result) => { if (active) setUsage(result); })
      .catch(() => { if (active) setUsage(null); });
    return () => { active = false; };
  }, [refreshKey]);

  if (!usage) return null;

  return (
    <div className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground">ဒီနေ့ AI အသုံးပြုမှု</span>
        <span className="font-semibold tabular-nums text-foreground">{usage.used}/{usage.dailyLimit} ကြိမ်</span>
      </div>
      <p className="mt-1">ကျန်ရှိသော အသုံးပြုခွင့် — {usage.remaining} ကြိမ်</p>
      {usage.remaining === 0 && (
        <p className="mt-2 text-amber-600 dark:text-amber-400">
          နောက်တစ်ကြိမ် ပြန်သုံးနိုင်မည့်အချိန် — {new Date(usage.resetAt).toLocaleString()}
        </p>
      )}
    </div>
  );
}
