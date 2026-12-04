import { describe, expect, it } from "vitest";
import { verifyCloudflareAccessRequest } from "./cloudflare-access";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

describe("Cloudflare Access JWT authentication", () => {
  it("fails closed when Access settings are missing", async () => {
    const result = await verifyCloudflareAccessRequest(new Request("https://example.test"), {});
    expect(result.status).toBe("not_configured");
  });

  it("rejects missing and malformed Access assertions", async () => {
    const config = {
      teamDomain: "owner-team.cloudflareaccess.com",
      audience: "voiceover-audience",
      ownerEmail: "owner@example.com",
    };
    expect((await verifyCloudflareAccessRequest(new Request("https://example.test"), config)).status).toBe("unauthorized");
    expect((await verifyCloudflareAccessRequest(new Request("https://example.test", {
      headers: { "cf-access-jwt-assertion": "not.a.jwt" },
    }), config)).status).toBe("unauthorized");
  });

  it("accepts only a correctly signed token for the configured owner and audience", async () => {
    const now = 1_800_000_000_000;
    const domain = `owner-${now}.cloudflareaccess.com`;
    const config = { teamDomain: domain, audience: "voiceover-audience", ownerEmail: "owner@example.com" };
    const pair = await crypto.subtle.generateKey({
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    }, true, ["sign", "verify"]);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const kid = "voiceover-test-key";
    const header = encodeJson({ alg: "RS256", kid, typ: "JWT" });
    const payload = encodeJson({
      iss: `https://${domain}`,
      aud: ["another-app", config.audience],
      exp: Math.floor(now / 1000) + 300,
      iat: Math.floor(now / 1000),
      sub: "owner-subject",
      email: "OWNER@example.com",
    });
    const signingInput = `${header}.${payload}`;
    const signature = new Uint8Array(await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      pair.privateKey,
      new TextEncoder().encode(signingInput),
    ));
    const token = `${signingInput}.${base64Url(signature)}`;
    const fetcher: typeof fetch = async () => Response.json({ keys: [{ ...publicJwk, kid, alg: "RS256", use: "sig" }] });
    const request = new Request("https://example.test/api/voiceover", {
      headers: { "cf-access-jwt-assertion": token },
    });
    expect((await verifyCloudflareAccessRequest(request, config, { fetcher, now })).status).toBe("authorized");

    // The deployed Worker uses the Cloudflare account-members policy as its
    // identity gate, so a signed token for this exact Access app is sufficient.
    const accountPolicyConfig = { teamDomain: domain, audience: config.audience };
    expect((await verifyCloudflareAccessRequest(request, accountPolicyConfig, { fetcher, now })).status).toBe("authorized");

    const wrongOwner = { ...config, ownerEmail: "other@example.com" };
    expect((await verifyCloudflareAccessRequest(request, wrongOwner, { fetcher, now })).status).toBe("unauthorized");
  });
});
