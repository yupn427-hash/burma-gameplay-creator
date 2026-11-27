import { useState, useCallback } from "react";

export type TaskStatus = "idle" | "loading" | "success" | "error";

/** Tracks one async action's status. Swap the passed function for a real server call later. */
export function useTask<T, A extends unknown[]>(fn: (...args: A) => Promise<T>) {
  const [status, setStatus] = useState<TaskStatus>("idle");
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (...args: A) => {
    setStatus("loading");
    setError(null);
    try {
      const r = await fn(...args);
      setData(r);
      setStatus("success");
    } catch (e) {
      setError(e instanceof Error ? e.message : "အမှားတစ်ခု ဖြစ်ပွားခဲ့သည်");
      setStatus("error");
    }
  }, [fn]);
  const reset = () => { setStatus("idle"); setData(null); setError(null); };
  return { status, data, error, run, reset };
}
