import type { EventKind, MissionEvent } from "./contracts";

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
const canonical = (value: unknown) => JSON.stringify(value);

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return hex(digest);
}

async function hmac(value: string, signingKey: string): Promise<string> {
  if (typeof signingKey !== "string" || signingKey.length < 32) throw new Error("JOURNAL_SIGNING_KEY_INVALID");
  const key = await crypto.subtle.importKey("raw", encoder.encode(signingKey), { name:"HMAC", hash:"SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export async function createJournalEvent<T extends Record<string, unknown>>(
  input: { id: string; missionId: string; seq: number; kind: EventKind; payload: T; previousDigest: string | null; signingKey:string; at?: string }
): Promise<MissionEvent<T>> {
  const at = input.at ?? new Date().toISOString();
  const body = { id: input.id, missionId: input.missionId, seq: input.seq, kind: input.kind, at, payload: input.payload, previousDigest: input.previousDigest };
  const digest = await sha256(canonical(body));
  const signature = await hmac(digest,input.signingKey);
  return { ...body, digest, signature };
}

export async function verifyJournal(events: MissionEvent[], signingKey:string): Promise<boolean> {
  let previous: string | null = null;
  let seq = 0;
  for (const event of events) {
    if (event.seq !== ++seq || event.previousDigest !== previous) return false;
    const verifiedEvent: MissionEvent = await createJournalEvent<Record<string, unknown>>({
      id: event.id, missionId: event.missionId, seq: event.seq, kind: event.kind,
      payload: event.payload as Record<string, unknown>, previousDigest: previous, at: event.at, signingKey
    });
    if (verifiedEvent.digest !== event.digest || verifiedEvent.signature !== event.signature) return false;
    previous = event.digest;
  }
  return true;
}
