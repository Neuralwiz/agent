import { describe, expect, it } from "vitest";
import { createJournalEvent, verifyJournal } from "../src/core/journal";

const signingKey = "test-journal-signing-key-with-at-least-32-characters";

describe("mission journal", () => {
  it("creates a sequential HMAC-signed digest chain and detects payload tampering", async () => {
    const first = await createJournalEvent({id:"e1",missionId:"m1",seq:1,kind:"mission.started",payload:{goal:"inspect"},previousDigest:null,signingKey});
    const second = await createJournalEvent({id:"e2",missionId:"m1",seq:2,kind:"activity",payload:{label:"opened"},previousDigest:first.digest,signingKey});
    expect(await verifyJournal([first,second],signingKey)).toBe(true);
    const changed = {...second,payload:{label:"changed"}};
    expect(await verifyJournal([first,changed],signingKey)).toBe(false);
    expect(await verifyJournal([first,second],"different-key-that-is-at-least-32-chars")).toBe(false);
  });
  it("rejects sequence gaps and broken links", async () => {
    const event = await createJournalEvent({id:"e1",missionId:"m1",seq:2,kind:"activity",payload:{},previousDigest:null,signingKey});
    expect(await verifyJournal([event],signingKey)).toBe(false);
  });
});
