import { describe, expect, it, vi } from "vitest";
import { CapabilityRegistry, validateArguments } from "../src/core/tool-registry";

describe("capability registry", () => {
  const schema = { type:"object", additionalProperties:false, properties:{url:{type:"string",maxLength:40}}, required:["url"] };
  it("accepts only declared, bounded arguments", () => {
    expect(validateArguments(schema,{url:"https://example.com"})).toEqual({url:"https://example.com"});
    expect(() => validateArguments(schema,{url:"x".repeat(41)})).toThrow("TOOL_ARGUMENT_INVALID:url");
    expect(() => validateArguments(schema,{url:"https://example.com",extra:true})).toThrow("TOOL_ARGUMENT_UNKNOWN_FIELD:extra");
    expect(() => validateArguments(schema,{})).toThrow("TOOL_ARGUMENT_REQUIRED:url");
  });
  it("executes only registered capabilities", async () => {
    const registry = new CapabilityRegistry();
    const execute = vi.fn(async (args:Record<string,unknown>)=>({ok:true,url:args.url}));
    registry.register({name:"browser_open",description:"Open page",risk:"read",parameters:schema,execute});
    await expect(registry.execute("browser_open",{url:"https://example.com"})).resolves.toEqual({ok:true,url:"https://example.com"});
    expect(execute).toHaveBeenCalledOnce();
    await expect(registry.execute("browser_unknown",{})).rejects.toThrow("TOOL_NOT_FOUND");
  });
});
