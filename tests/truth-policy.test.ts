import { describe, expect, it } from "vitest";
import { validateAnswer } from "../src/core/truth-policy";

describe("evidence-backed answer policy", () => {
  it("keeps claims supported by this run's tool receipts", () => {
    const result = validateAnswer("I opened the page and read the homepage.", [
      { tool:"browser_open", status:"ok" }
    ]);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("I opened the page");
  });
  it("removes claims without matching receipts", () => {
    const result = validateAnswer("I clicked the checkout button and paid for the order.", []);
    expect(result.violations).toContain("browser_click");
    expect(result.violations).toContain("external_action");
    expect(result.answer).toContain("can't substantiate");
  });
  it("preserves negated claims and future offers", () => {
    const result = validateAnswer("I have not submitted the form. I can help you review it.", []);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("I have not submitted");
  });
  it("recognizes Swedish action claims and blocks unsupported mutations", () => {
    const result = validateAnswer("Jag öppnade sidan och jag publicerade inlägget.", [
      { tool:"browser_open", status:"ok" }
    ]);
    expect(result.violations).toContain("external_action");
    expect(result.answer).not.toContain("publicerade inlägget");
  });
  it("never treats a browser observation as verification", () => {
    const result = validateAnswer("I verified that the website is secure.", [
      { tool:"browser_observe", status:"ok" }
    ]);
    expect(result.violations).toContain("verification");
  });
});
