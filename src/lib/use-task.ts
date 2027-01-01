import { useState, useCallback, useEffect, useRef } from "react";

export type TaskStatus = "idle" | "loading" | "success" | "error";

type PersistedTask<T> =
  | { status: "pending"; args: unknown[] }
  | { status: "success"; data: T };

const readPersisted = <T,>(key: string): PersistedTask<T> | null => {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) as PersistedTask<T> : null;
  } catch {
    return null;
  }
};

/**
 * Deduplicates and case-insensitively normalizes hashtags in a text string or array,
 * preserving the exact casing and format of the first occurrence of each unique hashtag.
 */
export function deduplicateHashtags(input: string): string {
  const seen = new Set<string>();
  // Regex to match hashtags (e.g., #word)
  return input.replace(/(#[\p{L}\p{N}_]+)/gu, (match) => {
    const lower = match.toLowerCase();
    if (seen.has(lower)) {
      return "";
    }
    seen.add(lower);
    return match;
  }).replace(/\s{2,}/g, " ").trim();
}

/**
 * Tracks async work, ignores late responses after cancellation, and can resume
 * the last task after a same-tab refresh when a persistence key is provided.
 * A resumed task is re-submitted; it is not the original server request.
 */
export function useTask<T, A extends unknown[]>(fn: (...args: A) => Promise<T>, persistKey?: string) {
  const [status, setStatus] = useState<TaskStatus>("idle");
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(async (...args: A) => {
    const id = ++requestId.current;
    controller.current?.abort();
    const abortController = new AbortController();
    controller.current = abortController;
    setStatus("loading");
    setError(null);
    if (persistKey) {
      try {
        window.sessionStorage.setItem(persistKey, JSON.stringify({ status: "pending", args }));
      } catch { /* Storage may be unavailable or full. */ }
    }
    try {
      const invoke = fn as (...callArgs: unknown[]) => Promise<T>;
      let result = await invoke(...args, abortController.signal);
      if (typeof result === "string") {
        result = deduplicateHashtags(result) as unknown as T;
      } else if (result && typeof result === "object" && "caption" in result && typeof (result as any).caption === "string") {
        result = {
          ...(result as any),
          caption: deduplicateHashtags((result as any).caption),
        } as unknown as T;
      }
      if (id !== requestId.current) return;
      setData(result);
      setStatus("success");
      if (persistKey) {
        try {
          window.sessionStorage.setItem(persistKey, JSON.stringify({ status: "success", data: result }));
        } catch { /* The result remains available in the current page. */ }
      }
    } catch (e) {
      if (id !== requestId.current || abortController.signal.aborted) return;
      setError(e instanceof Error ? e.message : "အမှားတစ်ခု ဖြစ်ပွားခဲ့သည်");
      setStatus("error");
      if (persistKey) {
        try { window.sessionStorage.removeItem(persistKey); } catch { /* Ignore storage failures. */ }
      }
    }
  }, [fn, persistKey]);

  const cancel = useCallback(() => {
    requestId.current += 1;
    controller.current?.abort();
    controller.current = null;
    setStatus("idle");
    setData(null);
    setError(null);
    if (persistKey) {
      try { window.sessionStorage.removeItem(persistKey); } catch { /* Ignore storage failures. */ }
    }
  }, [persistKey]);

  const reset = useCallback(() => {
    requestId.current += 1;
    controller.current?.abort();
    controller.current = null;
    setStatus("idle");
    setData(null);
    setError(null);
    if (persistKey) {
      try { window.sessionStorage.removeItem(persistKey); } catch { /* Ignore storage failures. */ }
    }
  }, [persistKey]);

  useEffect(() => {
    if (!persistKey) return;
    const saved = readPersisted<T>(persistKey);
    if (!saved) return;
    if (saved.status === "success") {
      setData(saved.data);
      setStatus("success");
    } else if (Array.isArray(saved.args)) {
      void run(...saved.args as A);
    }
  }, [persistKey, run]);

  useEffect(() => () => { requestId.current += 1; controller.current?.abort(); }, []);

  return { status, data, error, run, reset, cancel };
}


/** Abortable one-off actions such as database saves. Unlike useTask, these are never replayed after refresh. */
export function useCancelableAction<T, A extends unknown[]>(
  fn: (...args: [...A, AbortSignal]) => Promise<T>,
) {
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const run = useCallback(async (...args: A): Promise<T> => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    try {
      const res = await fn(...args, current.signal);
      if (typeof res === "string") {
        return deduplicateHashtags(res) as unknown as T;
      } else if (res && typeof res === "object" && "caption" in res && typeof (res as any).caption === "string") {
        return {
          ...(res as any),
          caption: deduplicateHashtags((res as any).caption),
        } as unknown as T;
      }
      return res;
    } finally {
      if (controller.current === current) {
        controller.current = null;
        setLoading(false);
      }
    }
  }, [fn]);
  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setLoading(false);
  }, []);
  useEffect(() => () => { controller.current?.abort(); }, []);
  return { loading, run, cancel };
}
