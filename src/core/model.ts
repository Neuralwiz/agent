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
  streamTurn?(input: { model: string; messages: ModelMessage[]; tools: ModelTool[] }): Promise<Response>;
}

type StreamToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

/** Consume OpenAI-compatible SSE while preserving partial tool-call arguments. */
export async function readModelStream(
  response: Response,
  onDelta?: (delta: string) => void | Promise<void>,
  signal?: AbortSignal
): Promise<ModelResponse> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    const code = typeof body.error === "string" ? body.error : response.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_UPSTREAM_FAILED";
    throw new Error(code);
  }
  if (!response.body) throw new Error("MODEL_RESPONSE_EMPTY");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let finishReason = "unknown";
  let sawDone = false;
  const calls = new Map<number, StreamToolCall>();
  const cancelOnAbort = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", cancelOnAbort, { once:true });
  if (signal?.aborted) cancelOnAbort();

  const consumeFrame = async (frame: string) => {
    const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
    if (!data || data === "[DONE]") { if (data === "[DONE]") sawDone = true; return; }
    let packet: Record<string, unknown>;
    try { packet = JSON.parse(data) as Record<string, unknown>; }
    catch { throw new Error("MODEL_STREAM_INVALID"); }
    const choices = Array.isArray(packet.choices) ? packet.choices : [];
    for (const rawChoice of choices) {
      if (!rawChoice || typeof rawChoice !== "object") continue;
      const choice = rawChoice as Record<string, unknown>;
      if (typeof choice.finish_reason === "string") finishReason = choice.finish_reason;
      const delta = choice.delta && typeof choice.delta === "object" ? choice.delta as Record<string, unknown> : {};
      if (typeof delta.content === "string" && delta.content) {
        content += delta.content;
        await onDelta?.(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const rawCall of delta.tool_calls) {
          if (!rawCall || typeof rawCall !== "object") continue;
          const part = rawCall as Record<string, unknown>;
          const index = Number.isSafeInteger(part.index) ? Number(part.index) : 0;
          let call = calls.get(index);
          if (!call) {
            call = { id: typeof part.id === "string" ? part.id : "", type: "function", function: { name: "", arguments: "" } };
            calls.set(index, call);
          }
          if (typeof part.id === "string") call.id = part.id;
          const fn = part.function && typeof part.function === "object" ? part.function as Record<string, unknown> : {};
          if (typeof fn.name === "string") call.function.name += fn.name;
          if (typeof fn.arguments === "string") call.function.arguments += fn.arguments;
        }
      }
    }
  };

  try {
    while (true) {
      if (signal?.aborted) throw new Error("AGENT_ABORTED");
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.search(/\r?\n\r?\n/);
      while (boundary >= 0) {
        const match = buffer.slice(boundary).match(/^\r?\n\r?\n/);
        const separatorLength = match?.[0].length || 2;
        await consumeFrame(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + separatorLength);
        boundary = buffer.search(/\r?\n\r?\n/);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) await consumeFrame(buffer);
  } catch (error) {
    try { await reader.cancel(); } catch { /* release stream */ }
    if (signal?.aborted) throw new Error("AGENT_ABORTED");
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancelOnAbort);
    reader.releaseLock();
  }
  if (signal?.aborted) throw new Error("AGENT_ABORTED");

  const toolCalls = [...calls.entries()].sort(([a],[b]) => a-b).map(([,call]) => call);
  if (!content && !toolCalls.length) throw new Error(sawDone ? "MODEL_RESPONSE_EMPTY" : "MODEL_STREAM_INCOMPLETE");
  if (toolCalls.some(call => !call.id || !call.function.name || !call.function.arguments)) throw new Error("MODEL_TOOL_CALL_INCOMPLETE");
  return {
    message: { role: "assistant", content: content || null, ...(toolCalls.length ? { tool_calls:toolCalls } : {}) },
    finishReason
  };
}

export async function completeTurn(input: {
  gateway: ModelGateway;
  model: string;
  messages: ModelMessage[];
  tools: ModelTool[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onDelta?: (delta: string) => void | Promise<void>;
}): Promise<ModelResponse> {
  if (!input.gateway || (typeof input.gateway.completeTurn !== "function" && typeof input.gateway.streamTurn !== "function")) {
    throw new Error("MODEL_NOT_CONFIGURED");
  }
  if (input.signal?.aborted) throw new Error("AGENT_ABORTED");
  const timeoutMs = input.timeoutMs ?? 120_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const streamSignal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal;
  try {
    const operation = async () => {
      if (typeof input.gateway.streamTurn === "function") {
        try {
          const response = await input.gateway.streamTurn({ model:input.model, messages:input.messages, tools:input.tools });
          return await readModelStream(response, input.onDelta, streamSignal);
        } catch (error) {
          if (input.signal?.aborted) throw new Error("AGENT_ABORTED");
          if (timeoutSignal.aborted) throw new Error("MODEL_TIMEOUT");
          const message = error instanceof Error ? error.message : "";
          // The companion gateway may not be deployed yet. Fall back only when
          // the RPC method itself is absent; never retry provider failures and
          // accidentally spend credits twice.
          if (!/no such (rpc )?method|unknown rpc method|method .*not found/i.test(message)) throw error;
        }
      }
      return input.gateway.completeTurn({ model:input.model, messages:input.messages, tools:input.tools });
    };
    return await withTimeout(operation(), {
      timeoutMs, timeoutCode: "MODEL_TIMEOUT", signal: input.signal
    });
  } catch (error) {
    if (input.signal?.aborted) throw new Error("AGENT_ABORTED");
    if (timeoutSignal.aborted) throw new Error("MODEL_TIMEOUT");
    throw new Error(error instanceof Error && /^[A-Z0-9_:.-]{3,100}$/.test(error.message) ? error.message : "MODEL_UPSTREAM_FAILED");
  }
}
