import { describe, expect, it } from "vitest";
import { applyReviewGate } from "../src/core/review-gate";

describe("mission review gate", () => {
  it("does not promote a consistent review to verified", () => {
    expect(applyReviewGate({ status:"completed", answer:"Inspected.", requiresEvidence:true, verdict:"consistent" }))
      .toEqual({ status:"completed", answer:"Inspected." });
  });
  it("downgrades evidence-based missions when review is insufficient", () => {
    const result = applyReviewGate({ status:"completed", answer:"Done.", requiresEvidence:true, verdict:"insufficient" });
    expect(result.status).toBe("unknown");
    expect(result.answer).toContain("inte verifierat");
  });
  it("fails closed when the reviewer is unavailable", () => {
    const result = applyReviewGate({ status:"completed", answer:"Done.", requiresEvidence:true, verdict:"unavailable" });
    expect(result.status).toBe("unknown");
    expect(result.answer).toContain("oberoende kontrollen");
  });
  it("does not penalize ordinary conversation without an evidence requirement", () => {
    expect(applyReviewGate({ status:"completed", answer:"Hello.", requiresEvidence:false, verdict:"unavailable" }))
      .toEqual({ status:"completed", answer:"Hello." });
  });
  it("preserves explicit handoff and already uncertain states", () => {
    expect(applyReviewGate({ status:"waiting_owner", answer:"Need owner.", requiresEvidence:true, verdict:"concerns" }))
      .toEqual({ status:"waiting_owner", answer:"Need owner." });
  });
});
