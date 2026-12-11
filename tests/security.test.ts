import { describe, expect, it } from "vitest";
import { assertHostAllowed, assertReadOnlyAction, classifyAction, explicitHostsFromOwnerText, normalizePublicUrl, sanitizeUntrustedText } from "../src/core/security";

describe("Agent security boundary", () => {
  it("accepts public HTTP(S) addresses and removes fragments", () => {
    expect(normalizePublicUrl("https://example.com/path?q=1#secret").hash).toBe("");
    expect(() => normalizePublicUrl("file:///etc/passwd")).toThrow("URL_SCHEME_BLOCKED");
  });
  it("blocks private and credential-bearing destinations", () => {
    for (const url of ["http://localhost", "http://127.0.0.1", "http://192.168.1.2", "https://user:pass@example.com", "http://[::1]"]) {
      expect(() => normalizePublicUrl(url)).toThrow();
    }
  });
  it("derives browser host grants only from owner-authored URLs", () => {
    expect(explicitHostsFromOwnerText("Inspect https://example.com/products and www.example.org")).toEqual(["example.com", "www.example.org"]);
  });
  it("enforces owner-scoped host allowlists", () => {
    expect(() => assertHostAllowed(new URL("https://sub.example.com"), ["example.com"])).not.toThrow();
    expect(() => assertHostAllowed(new URL("https://other.com"), ["example.com"])).toThrow("BROWSER_HOST_OUT_OF_SCOPE");
  });
  it("classifies consequential controls conservatively", () => {
    expect(classifyAction("Continue reading", "click")).toBe("read");
    expect(classifyAction("Submit application", "click")).toBe("external");
    expect(classifyAction("Delete account", "click")).toBe("destructive");
    expect(classifyAction("Add to cart", "click")).toBe("external");
    expect(() => assertReadOnlyAction("Pay now", "click")).toThrow();
  });
  it("redacts common secrets and identifiers from page text", () => {
    expect(sanitizeUntrustedText("Bearer abcdefghijklmnop token xai-abcdefghijklmnop").includes("abcdefghijklmnop")).toBe(false);
  });
});


  it("classifies Swedish identity, payment and submission controls as consequential", () => {
    for (const label of ["Logga in", "Skapa konto", "Registrera"]) {
      expect(classifyAction(label, "click")).toBe("identity");
      expect(() => assertReadOnlyAction(label, "click")).toThrow("OWNER_APPROVAL_REQUIRED:IDENTITY");
    }
    for (const label of ["Skicka in", "Bekräfta betalning", "Slutför köp", "Betala nu"]) {
      expect(classifyAction(label, "click")).toBe("external");
      expect(() => assertReadOnlyAction(label, "click")).toThrow("OWNER_APPROVAL_REQUIRED:EXTERNAL");
    }
  });
