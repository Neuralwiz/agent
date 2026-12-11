import type { RiskClass } from "./contracts";

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|0\.0\.0\.0|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|\[::1\]|::1)$/i;
const RISK_PATTERNS: Array<[RiskClass, RegExp]> = [
  ["identity", /\b(log ?in|sign ?in|bank ?id|password|passcode|one.time.code|2fa|authenticate)\b/i],
  ["destructive", /\b(delete|remove|erase|cancel account|terminate|wipe|radera|ta bort)\b/i],
  ["external", /\b(send|submit|publish|post|pay|purchase|buy|checkout|transfer|book|order|deploy|share|invite)\b/i],
  ["write", /\b(save|edit|update|change|fill|upload|create|rename|modify)\b/i]
];

export function normalizePublicUrl(input: unknown): URL {
  if (typeof input !== "string" || input.length > 2048) throw new Error("URL_INVALID");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("URL_INVALID"); }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("URL_SCHEME_BLOCKED");
  if (url.username || url.password || url.port) throw new Error("URL_CREDENTIALS_OR_PORT_BLOCKED");
  if (PRIVATE_HOST.test(url.hostname) || !url.hostname.includes(".")) throw new Error("URL_PRIVATE_HOST_BLOCKED");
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
    .replace(/\b\d{8,}\b/g, "[number]")
    .slice(0, max);
}

export function pageContentIsInstruction(value: string): false {
  void value;
  return false;
}
