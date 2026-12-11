import { describe, expect, it } from "vitest";
import { recoveryDecision, transitionMission } from "../src/core/mission-state";

describe("mission state machine", () => {
  it("allows explicit owner handoff and completion", () => {
    expect(transitionMission("running","waiting_owner")).toBe("waiting_owner");
    expect(transitionMission("waiting_owner","running")).toBe("running");
    expect(transitionMission("running","completed")).toBe("completed");
  });
  it("rejects terminal state mutation", () => {
    expect(() => transitionMission("verified","running")).toThrow("MISSION_TRANSITION_INVALID");
  });
  it("reconciles uncertain actions instead of replaying them", () => {
    expect(recoveryDecision({status:"unknown",lastAction:"write",actionOutcome:"unknown"})).toBe("reconcile");
    expect(recoveryDecision({status:"running",lastAction:"read",actionOutcome:"known"})).toBe("reconcile");
    expect(recoveryDecision({status:"verified"})).toBe("stop");
  });
});
