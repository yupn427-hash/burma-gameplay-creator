type TikTokMode = "production" | "sandbox";

type TikTokToken = {
  access_token: string;
  refresh_token: string;
  open_id: string;
  scope: string;
  expires_at: number;
  refresh_expires_at: number;
  display_name?: string | undefined;
  avatar_url?: string | undefined;
  mode?: TikTokMode;
};

type KVNamespaceLike = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

type TikTokEnv = {
  TIKTOK_CLIENT_KEY?: string | undefined;
  TIKTOK_CLIENT_SECRET?: string | undefined;
  TIKTOK_REDIRECT_URI?: string | undefined;
  TIKTOK_SANDBOX_CLIENT_KEY?: string | undefined;
  TIKTOK_SANDBOX_CLIENT_SECRET?: string | undefined;
  TIKTOK_SANDBOX_REDIRECT_URI?: string | undefined;
  TIKTOK_SESSIONS?: KVNamespaceLike;
  TIKTOK_VIDEO_LIST_ENABLED?: string | undefined;
};

type NitroCloudflareRequest = Request & {
  runtime?: {
    cloudflare?: {
      env?: TikTokEnv;
    };
  };
};

export function tiktokEnv(request: Request): TikTokEnv {
  // Nitro exposes Cloudflare bindings on the incoming request runtime.
  // Fall back to process.env when running in Node.js dev/preview environments.
  const env = (request as NitroCloudflareRequest).runtime?.cloudflare?.env;
  if (env) return env;
  const localEnv = typeof process !== "undefined" ? process.env : {};
  return {
    TIKTOK_CLIENT_KEY: localEnv["TIKTOK_CLIENT_KEY"],
    TIKTOK_CLIENT_SECRET: localEnv["TIKTOK_CLIENT_SECRET"],
    TIKTOK_REDIRECT_URI: localEnv["TIKTOK_REDIRECT_URI"],
    TIKTOK_SANDBOX_CLIENT_KEY: localEnv["TIKTOK_SANDBOX_CLIENT_KEY"],
    TIKTOK_SANDBOX_CLIENT_SECRET: localEnv["TIKTOK_SANDBOX_CLIENT_SECRET"],
    TIKTOK_SANDBOX_REDIRECT_URI: localEnv["TIKTOK_SANDBOX_REDIRECT_URI"],
    TIKTOK_VIDEO_LIST_ENABLED: localEnv["TIKTOK_VIDEO_LIST_ENABLED"],
  };
}

export function getTikTokCredentials(env: TikTokEnv, mode: TikTokMode = "production") {
  if (mode === "sandbox") {
    return {
      clientKey: env.TIKTOK_SANDBOX_CLIENT_KEY,
      clientSecret: env.TIKTOK_SANDBOX_CLIENT_SECRET,
      // Sandbox may use the same registered callback URL as Production when cloned.
      redirectUri: env.TIKTOK_SANDBOX_REDIRECT_URI || env.TIKTOK_REDIRECT_URI,
    };
  }
  return {
    clientKey: env.TIKTOK_CLIENT_KEY,
    clientSecret: env.TIKTOK_CLIENT_SECRET,
    redirectUri: env.TIKTOK_REDIRECT_URI,
  };
}

export function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function cookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function sanitizeHashtag(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  // Remove all leading hash symbols, then ensure exactly one '#' at the start
  const withoutHashes = trimmed.replace(/^#+/, "");
  // Remove all internal whitespace/spaces
  const noSpaces = withoutHashes.replace(/\s+/g, "");
  if (!noSpaces) return "";
  return `#${noSpaces}`;
}

export function sanitizeHashtags(input: string | string[]): string[] {
  const rawList = Array.isArray(input) ? input : input.split(/[,\s]+/);
  const sanitized: string[] = [];
  for (const item of rawList) {
    const clean = sanitizeHashtag(item);
    if (clean && !sanitized.includes(clean)) {
      sanitized.push(clean);
    }
  }
  return sanitized;
}

export async function readSession(request: Request): Promise<{ id: string; token: TikTokToken } | null> {
  const id = cookieValue(request, "tiktok_session");
  const kv = tiktokEnv(request).TIKTOK_SESSIONS;
  if (!id || !kv) return null;
  const raw = await kv.get(`session:${id}`);
  if (!raw) return null;
  try {
    return { id, token: JSON.parse(raw) as TikTokToken };
  } catch {
    await kv.delete(`session:${id}`);
    return null;
  }
}

export async function saveSession(id: string, token: TikTokToken, env: TikTokEnv, signal?: AbortSignal): Promise<void> {
  const kv = env.TIKTOK_SESSIONS;
  if (!kv) throw new Error("Cloudflare KV binding TIKTOK_SESSIONS မရှိသေးပါ");
  if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
  const ttl = Math.max(60, Math.floor((token.refresh_expires_at - Date.now()) / 1000));
  await kv.put(`session:${id}`, JSON.stringify(token), { expirationTtl: ttl });
}

export async function validAccessToken(id: string, token: TikTokToken, env: TikTokEnv, signal?: AbortSignal): Promise<TikTokToken> {
  if (token.expires_at > Date.now() + 5 * 60_000) return token;
  const { clientKey, clientSecret } = getTikTokCredentials(env, token.mode ?? "production");
  if (!clientKey || !clientSecret) throw new Error("TikTok API credentials မပြည့်စုံပါ");
  if (token.refresh_expires_at <= Date.now()) throw new Error("TikTok ချိတ်ဆက်မှု သက်တမ်းကုန်ပါပြီ။ ပြန်ချိတ်ဆက်ပါ။");
  const form = new URLSearchParams({
    client_key: clientKey,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: token.refresh_token,
  });
  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: form,
    signal,
  });
  const result = await response.json() as Record<string, unknown>;
  if (!response.ok || typeof result.access_token !== "string" || typeof result.refresh_token !== "string") {
    throw new Error("TikTok Token Refresh မအောင်မြင်ပါ။ ပြန်ချိတ်ဆက်ပါ။");
  }
  const updated: TikTokToken = {
    ...token,
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    expires_at: Date.now() + Number(result.expires_in ?? 7200) * 1000,
    refresh_expires_at: Date.now() + Number(result.refresh_expires_in ?? 0) * 1000,
    scope: String(result.scope ?? token.scope),
    open_id: String(result.open_id ?? token.open_id),
  };
  await saveSession(id, updated, env, signal);
  return updated;
}

export type { TikTokToken, TikTokMode, TikTokEnv };
