import { describe, expect, it } from "vitest";
import { reviewMissionOutcome } from "../src/core/meta-critic";

const gateway = (content: string) => ({
  completeTurn: async () => ({ message: { role: "assistant" as const, content }, finishReason: "stop" })
});

describe("independent mission MetaCritic", () => {
  it("accepts a well-formed review without promoting verification", async () => {
    const review = await reviewMissionOutcome({
      gateway: gateway(JSON.stringify({ verdict: "consistent", summary: "The answer matches the observed page.", findings: [] })),
      model: "test-model",
      goal: "Inspect the public homepage",
      answer: "I inspected the homepage.",
      status: "completed",
      receipts: [{ id: "r1", tool: "browser_open", status: "ok", url: "https://example.com", pageText: "Welcome" }]
    });
    expect(review.verdict).toBe("consistent");
    expect(review.summary).toContain("matches");
  });

  it("keeps insufficient evidence distinct from success", async () => {
    const review = await reviewMissionOutcome({
      gateway: gateway(JSON.stringify({ verdict: "insufficient", summary: "The requested outcome is not established.", findings: ["goal_not_proven"] })),
      model: "test-model",
      goal: "Confirm the order was delivered",
      answer: "The tracking page was opened.",
      status: "completed",
      receipts: [{ id: "r1", tool: "browser_open", status: "ok", url: "https://example.com", pageText: "Tracking" }]
    });
    expect(review.verdict).toBe("insufficient");
    expect(review.findings).toContain("goal_not_proven");
  });

  it("fails closed on malformed reviewer output and reviewer exceptions", async () => {
    const base = {
      model: "test-model",
      goal: "Inspect a page",
      answer: "Done",
      status: "completed",
      receipts: []
    };
    expect((await reviewMissionOutcome({ ...base, gateway: gateway("not json") })).verdict).toBe("unavailable");
    expect((await reviewMissionOutcome({ ...base, gateway: { completeTurn: async () => { throw new Error("offline"); } } })).verdict).toBe("unavailable");
  });

  it("propagates cancellation instead of completing a mission during review", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(reviewMissionOutcome({
      gateway: gateway(JSON.stringify({ verdict: "consistent", summary: "ok", findings: [] })),
      model: "test-model",
      goal: "Inspect",
      answer: "Done",
      status: "completed",
      receipts: [],
      signal: controller.signal
    })).rejects.toThrow("AGENT_ABORTED");
  });
});
