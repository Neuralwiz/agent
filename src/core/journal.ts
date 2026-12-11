import type { EventKind, MissionEvent } from "./contracts";

const encoder = new TextEncoder();
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}
const canonical = (value: unknown) => JSON.stringify(value);

export async function createJournalEvent<T extends Record<string, unknown>>(
  input: { id: string; missionId: string; seq: number; kind: EventKind; payload: T; previousDigest: string | null; at?: string }
): Promise<MissionEvent<T>> {
  const at = input.at ?? new Date().toISOString();
  const body = { id: input.id, missionId: input.missionId, seq: input.seq, kind: input.kind, at, payload: input.payload, previousDigest: input.previousDigest };
  const digest = await sha256(canonical(body));
  return { ...body, digest };
}

export async function verifyJournal(events: MissionEvent[]): Promise<boolean> {
  let previous: string | null = null;
  let seq = 0;
  for (const event of events) {
    if (event.seq !== ++seq || event.previousDigest !== previous) return false;
    const expected = await createJournalEvent({
      id: event.id, missionId: event.missionId, seq: event.seq, kind: event.kind,
      payload: event.payload as Record<string, unknown>, previousDigest: previous, at: event.at
    });
    if (expected.digest !== event.digest) return false;
    previous = event.digest;
  }
  return true;
}
