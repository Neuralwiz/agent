import { withTimeout } from "./async-guard";

export interface ModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  name?: string;
}
export interface ModelTool { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }
export interface ModelResponse { message: ModelMessage; finishReason: string }
export interface ModelGateway {
  completeTurn(input: { model: string; messages: ModelMessage[]; tools: ModelTool[] }): Promise<ModelResponse>;
}

export async function completeTurn(input: {
  gateway: ModelGateway;
  model: string;
  messages: ModelMessage[];
  tools: ModelTool[];
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<ModelResponse> {
  if (!input.gateway || typeof input.gateway.completeTurn !== "function") throw new Error("MODEL_NOT_CONFIGURED");
  if (input.signal?.aborted) throw new Error("AGENT_ABORTED");
  try {
    return await withTimeout(input.gateway.completeTurn({ model: input.model, messages: input.messages, tools: input.tools }), {
      timeoutMs: input.timeoutMs ?? 120_000, timeoutCode: "MODEL_TIMEOUT", signal: input.signal
    });
  } catch (error) {
    throw new Error(error instanceof Error && /^[A-Z0-9_:.-]{3,100}$/.test(error.message) ? error.message : "MODEL_UPSTREAM_FAILED");
  }
}
