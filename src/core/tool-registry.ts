import type { RiskClass } from "./contracts";
import { withTimeout } from "./async-guard";

export interface ToolDefinition {
  name: string;
  description: string;
  risk: RiskClass;
  parameters: Record<string, unknown>;
  timeoutMs?: number;
  execute(args: Record<string, unknown>): Promise<unknown>;
}
const NAME = /^[a-z][a-z0-9_]{1,63}$/;
const forbiddenKeys = new Set(["__proto__", "prototype", "constructor"]);

export function validateArguments(schema: Record<string, unknown>, input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("TOOL_ARGUMENTS_INVALID");
  const value = input as Record<string, unknown>;
  const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = Array.isArray(schema.required) ? schema.required as string[] : [];
  const additional = schema.additionalProperties === true;
  for (const key of Object.keys(value)) {
    if (forbiddenKeys.has(key) || (!additional && !(key in props))) throw new Error("TOOL_ARGUMENT_UNKNOWN_FIELD:" + key);
    const rule = props[key];
    if (!rule) continue;
    const item = value[key];
    if (rule.type === "string" && (typeof item !== "string" || (typeof rule.maxLength === "number" && item.length > rule.maxLength))) throw new Error("TOOL_ARGUMENT_INVALID:" + key);
    if (rule.type === "integer" && (!Number.isSafeInteger(item) || (typeof rule.minimum === "number" && Number(item) < rule.minimum) || (typeof rule.maximum === "number" && Number(item) > rule.maximum))) throw new Error("TOOL_ARGUMENT_INVALID:" + key);
    if (Array.isArray(rule.enum) && !(rule.enum as unknown[]).includes(item)) throw new Error("TOOL_ARGUMENT_INVALID:" + key);
  }
  for (const key of required) if (!(key in value)) throw new Error("TOOL_ARGUMENT_REQUIRED:" + key);
  return structuredClone(value);
}
export class CapabilityRegistry {
  readonly #tools = new Map<string, ToolDefinition>();
  register(tool: ToolDefinition): void {
    if (!NAME.test(tool.name) || this.#tools.has(tool.name)) throw new Error("TOOL_REGISTRATION_INVALID");
    this.#tools.set(tool.name, Object.freeze(tool));
  }
  get(name: string): ToolDefinition {
    const tool = this.#tools.get(name);
    if (!tool) throw new Error("TOOL_NOT_FOUND");
    return tool;
  }
  definitions() {
    return [...this.#tools.values()].map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } }));
  }
  async execute(name: string, raw: unknown): Promise<unknown> {
    const tool = this.get(name);
    return withTimeout(tool.execute(validateArguments(tool.parameters, raw)), {
      timeoutMs: tool.timeoutMs ?? 30_000, timeoutCode: "TOOL_TIMEOUT"
    });
  }
}
