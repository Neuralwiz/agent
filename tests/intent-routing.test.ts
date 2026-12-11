import { describe, expect, it } from "vitest";
import { requiresExplicitBrowserUrl } from "../src/core/intent-routing";

describe("web intent routing", () => {
  it.each([
    "Search for the latest Cloudflare Workers changes",
    "Research the best options and compare them",
    "Sök efter aktuella priser",
    "Jämför två publika API:er",
    "What is a Durable Object?"
  ])("does not demand a URL for research or conversation: %s", text => {
    expect(requiresExplicitBrowserUrl(text)).toBe(false);
  });

  it.each([
    "Open https://example.com",
    "Visit example.com",
    "Go to https://example.com/docs",
    "Inspect this page",
    "Öppna https://example.com",
    "Gå till example.com",
    "Kolla sidan på example.com"
  ])("requires an explicit URL for direct page navigation: %s", text => {
    expect(requiresExplicitBrowserUrl(text)).toBe(true);
  });
});
