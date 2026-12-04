type AccessConfig = {
  teamDomain?: string;
  audience?: string;
  ownerEmail?: string;
};

type AccessResult =
  | { status: "authorized" }
  | { status: "not_configured" }
  | { status: "unauthorized" }
  | { status: "unavailable" };

type JwtHeader = { alg?: unknown; kid?: unknown };
type AccessClaims = {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  iat?: unknown;
  sub?: unknown;
  email?: unknown;
};
type AccessJwk = JsonWebKey & { kid?: string };
type JwksResponse = { keys?: AccessJwk[] };

const CLOCK_SKEW_SECONDS = 60;
const JWKS_CACHE_MS = 5 * 60_000;
let jwksCache: { domain: string; keys: AccessJwk[]; expiresAt: number } | undefined;

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid base64url");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function decodeJsonSegment<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value))) as T;
}

function normalizeTeamDomain(value: string): string | null {
  const domain = value.trim().replace(/^https:\/\//i, "").replace(/\/$/, "").toLowerCase();
  return /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain) ? domain : null;
}

async function loadAccessKeys(
  domain: string,
  fetcher: typeof fetch,
  now: number,
  refresh = false,
): Promise<AccessJwk[]> {
  if (!refresh && jwksCache?.domain === domain && jwksCache.expiresAt > now) return jwksCache.keys;
  const response = await fetcher(`https://${domain}/cdn-cgi/access/certs`, {
    method: "GET",
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error("Cloudflare Access certificate lookup failed");
  const payload = await response.json() as JwksResponse;
  if (!Array.isArray(payload.keys) || payload.keys.length === 0) throw new Error("Cloudflare Access returned no signing keys");
  jwksCache = { domain, keys: payload.keys, expiresAt: now + JWKS_CACHE_MS };
  return payload.keys;
}

async function verifyToken(
  token: string,
  config: { domain: string; audience: string; ownerEmail?: string },
  fetcher: typeof fetch,
  nowMs: number,
): Promise<"valid" | "invalid" | "unavailable"> {
  if (token.length > 16_384) return "invalid";
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return "invalid";

  let header: JwtHeader;
  let claims: AccessClaims;
  let signature: Uint8Array;
  try {
    header = decodeJsonSegment<JwtHeader>(parts[0]);
    claims = decodeJsonSegment<AccessClaims>(parts[1]);
    signature = decodeBase64Url(parts[2]);
  } catch {
    return "invalid";
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) return "invalid";

  const now = Math.floor(nowMs / 1000);
  const audiences = typeof claims.aud === "string" ? [claims.aud] : Array.isArray(claims.aud) ? claims.aud : [];
  if (claims.iss !== `https://${config.domain}`
    || !audiences.includes(config.audience)
    || typeof claims.exp !== "number" || claims.exp <= now - CLOCK_SKEW_SECONDS
    || (typeof claims.nbf === "number" && claims.nbf > now + CLOCK_SKEW_SECONDS)
    || (typeof claims.iat === "number" && claims.iat > now + CLOCK_SKEW_SECONDS)
    || typeof claims.sub !== "string" || !claims.sub
    || (config.ownerEmail !== undefined && (
      typeof claims.email !== "string"
      || claims.email.trim().toLowerCase() !== config.ownerEmail
    ))) return "invalid";

  let keys: AccessJwk[];
  try {
    keys = await loadAccessKeys(config.domain, fetcher, nowMs);
    if (!keys.some((key) => key.kid === header.kid)) {
      keys = await loadAccessKeys(config.domain, fetcher, nowMs, true);
    }
  } catch {
    return "unavailable";
  }

  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA" && (!key.use || key.use === "sig") && (!key.alg || key.alg === "RS256"));
  if (!jwk) return "invalid";
  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      toArrayBuffer(signature),
      toArrayBuffer(new TextEncoder().encode(`${parts[0]}.${parts[1]}`)),
    );
    return valid ? "valid" : "invalid";
  } catch {
    return "invalid";
  }
}

/**
 * Verify the Cloudflare Access JWT at the API boundary. Missing configuration
 * fails closed. The exact Access issuer and audience are verified here; the
 * Cloudflare Access Worker policy determines which account members can obtain
 * a token. An optional email check remains available for stricter deployments.
 */
export async function verifyCloudflareAccessRequest(
  request: Request,
  config: AccessConfig,
  dependencies: { fetcher?: typeof fetch; now?: number } = {},
): Promise<AccessResult> {
  const domain = config.teamDomain ? normalizeTeamDomain(config.teamDomain) : null;
  const audience = config.audience?.trim();
  const ownerEmail = config.ownerEmail?.trim().toLowerCase();
  if (!domain || !audience || (ownerEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail))) {
    return { status: "not_configured" };
  }
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return { status: "unauthorized" };
  const result = await verifyToken(token, { domain, audience, ownerEmail }, dependencies.fetcher ?? fetch, dependencies.now ?? Date.now());
  if (result === "unavailable") return { status: "unavailable" };
  return result === "valid" ? { status: "authorized" } : { status: "unauthorized" };
}
