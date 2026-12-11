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
