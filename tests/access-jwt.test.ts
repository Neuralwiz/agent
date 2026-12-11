import { beforeAll, describe, expect, it } from "vitest";
import { verifyCloudflareAccessJwt } from "../src/core/security";

const teamDomain = "https://agent-test.cloudflareaccess.com";
const audience = "agent-app-audience";
const encoder = new TextEncoder();
const encode = (value: string | ArrayBuffer) => {
  const bytes = typeof value === "string" ? encoder.encode(value) : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};

describe("Cloudflare Access assertion verification", () => {
  let privateKey: CryptoKey;
  let publicJwk: JsonWebKey;

  beforeAll(async () => {
    const pair = await crypto.subtle.generateKey({
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    }, true, ["sign", "verify"]);
    privateKey = pair.privateKey;
    publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  });

  const token = async (claims: Record<string, unknown> = {}) => {
    const header = encode(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" }));
    const payload = encode(JSON.stringify({
      iss: teamDomain,
      aud: [audience],
      exp: Math.floor(Date.now() / 1000) + 120,
      ...claims
    }));
    const input = header + "." + payload;
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, encoder.encode(input));
    return input + "." + encode(signature);
  };

  const fetchJwks: typeof fetch = async () => new Response(JSON.stringify({
    keys: [{ ...publicJwk, kid: "test-key", alg: "RS256", use: "sig" }]
  }), { status: 200, headers: { "content-type": "application/json" } });

  it("accepts a correctly signed assertion for the configured issuer and audience", async () => {
    expect(await verifyCloudflareAccessJwt(await token(), { teamDomain, audience }, fetchJwks)).toBe(true);
  });

  it("rejects a tampered signature", async () => {
    const signed = await token();
    const parts = signed.split(".");
    const signature = parts[2];
    parts[2] = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    expect(await verifyCloudflareAccessJwt(parts.join("."), { teamDomain, audience }, fetchJwks)).toBe(false);
  });

  it("rejects a valid signature issued for another audience", async () => {
    expect(await verifyCloudflareAccessJwt(await token({ aud: ["another-app"] }), { teamDomain, audience }, fetchJwks)).toBe(false);
  });

  it("rejects an assertion from another issuer", async () => {
    expect(await verifyCloudflareAccessJwt(await token({ iss: "https://attacker.cloudflareaccess.com" }), { teamDomain, audience }, fetchJwks)).toBe(false);
  });

  it("rejects an untrusted or non-HTTPS key domain", async () => {
    expect(await verifyCloudflareAccessJwt(await token(), { teamDomain: "http://attacker.example", audience }, fetchJwks)).toBe(false);
  });
});
