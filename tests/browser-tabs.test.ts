import { describe, expect, it } from "vitest";
import { BrowserRunClient } from "../src/core/browser-run";
import type { BrowserRunBinding } from "../src/core/contracts";

function clientWithTabs(targets: Array<{id:string;type:string;url?:string;title?:string}>, selected?: string) {
  const values = new Map<string, unknown>();
  values.set("agent:browser-session:v1", "session-1");
  if (selected) values.set("agent:browser-selected-tab:v1", selected);
  const storage = {
    get: async (key:string) => values.get(key),
    put: async (key:string,value:unknown) => { values.set(key,value); }
  };
  const binding = {
    getSession: async () => ({ id:"session-1" }),
    devtools: { listTargets: async () => targets }
  } as unknown as BrowserRunBinding;
  return new BrowserRunClient({ binding, storage, allowedHosts:["example.com"], ownerGoal:"Inspect https://example.com" });
}

describe("browser tab scope", () => {
  it("lists only public tabs inside the owner-granted host scope", async () => {
    const browser = clientWithTabs([
      { id:"tab-1", type:"page", url:"https://example.com/start?token=hidden", title:"Start" },
      { id:"tab-2", type:"page", url:"https://docs.example.com/guide", title:"Docs" },
      { id:"tab-3", type:"page", url:"https://evil.example.net/", title:"Outside" },
      { id:"worker-1", type:"service_worker", url:"https://example.com/sw.js", title:"Worker" }
    ]);
    const tabs = await browser.listTabs();
    expect(tabs.map(tab => tab.id)).toEqual(["tab-1", "tab-2"]);
    expect(tabs[0].url).toBe("https://example.com/start");
  });

  it("marks the previously selected allowed tab as active", async () => {
    const browser = clientWithTabs([
      { id:"tab-1", type:"page", url:"https://example.com/one", title:"One" },
      { id:"tab-2", type:"page", url:"https://example.com/two", title:"Two" }
    ], "tab-2");
    const tabs = await browser.listTabs();
    expect(tabs.filter(tab => tab.active).map(tab => tab.id)).toEqual(["tab-2"]);
  });

  it("does not expose tabs with private or unsupported URLs", async () => {
    const browser = clientWithTabs([
      { id:"tab-1", type:"page", url:"http://127.0.0.1/admin", title:"Local" },
      { id:"tab-2", type:"page", url:"file:///etc/passwd", title:"File" },
      { id:"tab-3", type:"page", url:"about:blank", title:"Blank" }
    ]);
    expect(await browser.listTabs()).toEqual([]);
  });
});
