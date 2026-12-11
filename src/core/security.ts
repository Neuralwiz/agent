import type { RiskClass } from "./contracts";

const PRIVATE_HOST = /^localhost$/i;
function isPrivateAddress(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const parts = host.split(".");
  if (parts.length === 4 && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)) {
    const [a,b,c] = parts.map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 2 || b === 168)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0 && c === 113);
  }
  if (host.includes(":")) {
    return host === "::" || host === "::1" || host.startsWith("fc") || host.startsWith("fd") ||
      /^fe[89ab]/.test(host) || host.startsWith("ff") || host.startsWith("::ffff:") ||
      host.startsWith("2001:db8:") || host.startsWith("2002:");
  }
  return false;
}
const RISK_PATTERNS: Array<[RiskClass, RegExp]> = [
  ["identity", /\b(log ?in|sign ?in|sign ?up|register|create account|bank ?id|password|passcode|one.time.code|2fa|authenticate|verify identity|identity check)\b/i],
  ["destructive", /\b(delete|remove|erase|cancel account|terminate|wipe|radera|ta bort)\b/i],
  ["external", /\b(send|submit|publish|post|pay|purchase|buy|checkout|transfer|book|order|deploy|share|invite|subscribe|unsubscribe|consent|agree|accept)\b|add to (?:cart|basket)/i],
  ["write", /\b(save|edit|update|change|fill|upload|create|rename|modify)\b/i]
];

export function normalizePublicUrl(input: unknown): URL {
  if (typeof input !== "string" || input.length > 2048) throw new Error("URL_INVALID");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("URL_INVALID"); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("URL_SCHEME_BLOCKED");
  if (url.username || url.password || url.port) throw new Error("URL_CREDENTIALS_OR_PORT_BLOCKED");
  if (PRIVATE_HOST.test(url.hostname) || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local") || url.hostname.endsWith(".internal") || url.hostname.endsWith(".test") || url.hostname.endsWith(".invalid") || url.hostname.endsWith(".example") || isPrivateAddress(url.hostname) || !url.hostname.includes(".")) throw new Error("URL_PRIVATE_HOST_BLOCKED");
  if (url.hostname.endsWith(".internal") || url.hostname.endsWith(".test")) throw new Error("URL_PRIVATE_HOST_BLOCKED");
  url.hash = "";
  return url;
}

export function explicitHostsFromOwnerText(text: string): string[] {
  const found = new Set<string>();
  const candidates = [
    ...[...text.matchAll(/https?:\/\/[^\s<>"']+/gi)].map(match => match[0].replace(/[),.!?]+$/, "")),
    ...[...text.matchAll(/(?:^|\s)((?:www\.)?[a-z0-9][a-z0-9.-]+\.[a-z]{2,})(?=\s|$|[),!?])/gi)].map(match => "https://" + match[1])
  ];
  for (const candidate of candidates) {
    try { found.add(normalizePublicUrl(candidate).hostname.toLowerCase()); } catch { /* unsafe URL is not authority */ }
  }
  return [...found].slice(0, 8);
}

export function assertHostAllowed(url: URL, allowedHosts: string[]): void {
  if (!allowedHosts.some(host => url.hostname === host || url.hostname.endsWith("." + host))) {
    throw new Error("BROWSER_HOST_OUT_OF_SCOPE");
  }
}

export function classifyAction(label: string, operation: "navigate" | "observe" | "click" | "fill" | "scroll" | "submit"): RiskClass {
  if (operation === "navigate" || operation === "observe" || operation === "scroll") return "read";
  const text = label.trim();
  for (const [risk, pattern] of RISK_PATTERNS) if (pattern.test(text)) return risk;
  if (operation === "submit") return "external";
  if (operation === "fill") return "write";
  return "read";
}

export function assertReadOnlyAction(label: string, operation: "click" | "fill" | "submit"): void {
  const risk = classifyAction(label, operation);
  if (risk !== "read") throw new Error("OWNER_APPROVAL_REQUIRED:" + risk.toUpperCase());
}

export function sanitizeUntrustedText(value: unknown, max = 6000): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\u0000/g, "")
    .replace(/(?:Bearer\s+)[A-Za-z0-9._~+\/-]{12,}/gi, "Bearer [redacted]")
    .replace(/(?:xai-|sk-|gh[pousr]_)[A-Za-z0-9_-]{12,}/gi, "[secret]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[phone]")
    .replace(/\b\d{8,}\b/g, "[number]")
    .slice(0, max);
}

export function pageContentIsInstruction(value: string): false {
  void value;
  return false;
}

type AccessJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type AccessJwks = { keys?: AccessJwk[] };
type AccessClaims = { iss?: unknown; aud?: unknown; exp?: unknown; nbf?: unknown };
let accessJwksCache: { url: string; expiresAt: number; keys: AccessJwk[] } | null = null;

const decodeBase64Url = (value: string): Uint8Array => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
};

const parseJwtPart = <T>(value: string): T => JSON.parse(new TextDecoder().decode(decodeBase64Url(value))) as T;

/** Validate a Cloudflare Access assertion cryptographically; never trust decoded claims alone. */
export async function verifyCloudflareAccessJwt(
  token: string,
  config: { teamDomain: string; audience: string },
  fetcher: typeof fetch = fetch,
  now = Date.now()
): Promise<boolean> {
  try {
    if (!token || token.length > 16_384 || !config.audience) return false;
    const team = new URL(config.teamDomain);
    if (team.protocol !== "https:" || !team.hostname.endsWith(".cloudflareaccess.com") || team.username || team.password || team.port || team.pathname !== "/" || team.search || team.hash) return false;
    const teamDomain = team.origin;
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some(part => !part)) return false;
    const header = parseJwtPart<{ alg?: string; kid?: string }>(parts[0]);
    const claims = parseJwtPart<AccessClaims>(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return false;
    if (claims.iss !== teamDomain || !Array.isArray(claims.aud) || !claims.aud.includes(config.audience)) return false;
    if (typeof claims.exp !== "number" || claims.exp <= Math.floor(now / 1000)) return false;
    if (typeof claims.nbf === "number" && claims.nbf > Math.floor(now / 1000) + 60) return false;

    const jwksUrl = teamDomain + "/cdn-cgi/access/certs";
    let keys: AccessJwk[] | undefined;
    if (fetcher === fetch && accessJwksCache?.url === jwksUrl && accessJwksCache.expiresAt > now) {
      keys = accessJwksCache.keys;
    } else {
      const response = await fetcher(jwksUrl, { headers: { accept: "application/json" } });
      if (!response.ok) return false;
      const body = await response.json() as AccessJwks;
      if (!Array.isArray(body.keys)) return false;
      keys = body.keys;
      if (fetcher === fetch) accessJwksCache = { url: jwksUrl, expiresAt: now + 5 * 60_000, keys };
    }
    let jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
    if (!jwk && fetcher === fetch) {
      accessJwksCache = null;
      const response = await fetcher(jwksUrl, { headers: { accept: "application/json" } });
      if (!response.ok) return false;
      const body = await response.json() as AccessJwks;
      keys = Array.isArray(body.keys) ? body.keys : [];
      accessJwksCache = { url: jwksUrl, expiresAt: now + 5 * 60_000, keys };
      jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
    }
    if (!jwk) return false;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
    const signature = decodeBase64Url(parts[2]);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature.buffer as ArrayBuffer, signed.buffer as ArrayBuffer);
  } catch {
    return false;
  }
}
