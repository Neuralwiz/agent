import { describe, expect, it } from "vitest";
import { validateAnswer } from "../src/core/truth-policy";

describe("evidence-backed answer policy", () => {
  it("keeps claims supported by this run's tool receipts and attaches the receipt", () => {
    const result = validateAnswer("I opened the page and read the homepage.", [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Welcome to Example" }
    ]);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("I opened the page");
    expect(result.answer).toContain("[r1]");
  });
  it("accepts web research claims and source links backed by search results", () => {
    const result = validateAnswer("I searched the web and found the official docs at https://docs.example/guide.", [
      { id:"r1", tool:"search_web", status:"ok", sources:[{url:"https://docs.example/guide",text:"Official docs for the platform"}] }
    ]);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("[r1]");
  });
  it("accepts read claims backed by the lightweight web reader", () => {
    const result = validateAnswer("I read the documentation.", [
      { id:"r1", tool:"web_read", status:"ok", url:"https://docs.example/guide", pageText:"Documentation contents" }
    ]);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("[r1]");
  });
  it("removes claims without matching receipts", () => {
    const result = validateAnswer("I clicked the checkout button and paid for the order.", []);
    expect(result.violations).toContain("browser_click");
    expect(result.violations).toContain("external_action");
    expect(result.answer).toContain("can't substantiate");
  });
  it("catches coordinated external actions after a browser click", () => {
    const result = validateAnswer("I clicked the checkout button and paid for the order.", []);
    expect(result.violations).toContain("external_action");
  });
  it("preserves negated claims and future offers", () => {
    const result = validateAnswer("I have not submitted the form. I can help you review it.", []);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("I have not submitted");
  });
  it("recognizes Swedish action claims and blocks unsupported publication", () => {
    const result = validateAnswer("Jag öppnade sidan och jag publicerade inlägget.", [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Startsida" }
    ]);
    expect(result.violations).toContain("external_action");
    expect(result.answer).not.toContain("publicerade inlägget");
  });
  it("requires quotations and URLs to match a page observed in this run", () => {
    const result = validateAnswer('The homepage says "Welcome to Example" at https://example.com.', [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Welcome to Example" }
    ]);
    expect(result.violations).toEqual([]);
    expect(result.answer).toContain("[r1]");
    const invented = validateAnswer('The homepage says "Guaranteed free forever" at https://other.example.', [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Welcome to Example" }
    ]);
    expect(invented.violations).toContain("unbacked_quote");
    expect(invented.violations).toContain("uncited_url");
  });
  it("rejects fake receipt IDs and unverified counts", () => {
    const fake = validateAnswer("I opened the page [r99].", [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Example" }
    ]);
    expect(fake.violations).toContain("fake_receipt_reference");
    const count = validateAnswer("I visited three pages.", [
      { id:"r1", tool:"browser_open", status:"ok", url:"https://example.com", pageText:"Example" }
    ]);
    expect(count.violations).toContain("count_mismatch");
  });
  it("never treats a browser observation as verification", () => {
    const result = validateAnswer("I verified that the website is secure.", [
      { id:"r1", tool:"browser_observe", status:"ok", url:"https://example.com", pageText:"Example" }
    ]);
    expect(result.violations).toContain("verification");
  });
});
