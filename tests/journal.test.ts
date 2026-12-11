import { describe, expect, it } from "vitest";
import { createJournalEvent, verifyJournal } from "../src/core/journal";

describe("mission journal", () => {
  it("creates a sequential digest chain and detects payload tampering", async () => {
    const first = await createJournalEvent({id:"e1",missionId:"m1",seq:1,kind:"mission.started",payload:{goal:"inspect"},previousDigest:null});
    const second = await createJournalEvent({id:"e2",missionId:"m1",seq:2,kind:"activity",payload:{label:"opened"},previousDigest:first.digest});
    expect(await verifyJournal([first,second])).toBe(true);
    const changed = {...second,payload:{label:"changed"}};
    expect(await verifyJournal([first,changed])).toBe(false);
  });
  it("rejects sequence gaps and broken links", async () => {
    const event = await createJournalEvent({id:"e1",missionId:"m1",seq:2,kind:"activity",payload:{},previousDigest:null});
    expect(await verifyJournal([event])).toBe(false);
  });
});
