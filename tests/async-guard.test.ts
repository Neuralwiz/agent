import { describe, expect, it } from "vitest";
import { withTimeout } from "../src/core/async-guard";

describe("bounded asynchronous work", () => {
  it("returns work completed within its deadline", async () => {
    await expect(withTimeout(Promise.resolve("ok"), { timeoutMs: 50, timeoutCode: "TEST_TIMEOUT" })).resolves.toBe("ok");
  });
  it("returns a stable timeout code", async () => {
    await expect(withTimeout(new Promise(resolve => setTimeout(resolve, 30)), { timeoutMs: 2, timeoutCode: "TEST_TIMEOUT" })).rejects.toThrow("TEST_TIMEOUT");
  });
  it("propagates mission cancellation", async () => {
    const controller = new AbortController();
    const pending = withTimeout(new Promise(resolve => setTimeout(resolve, 30)), { timeoutMs: 100, timeoutCode: "TEST_TIMEOUT", signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow("AGENT_ABORTED");
  });
});
