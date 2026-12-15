import { describe, expect, it, vi } from "vitest";
import { readModelStream } from "../src/core/model";

function streamOf(...chunks: string[]) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  }));
}

describe("readModelStream", () => {
  it("emits text incrementally and assembles the final assistant message", async () => {
    const onDelta = vi.fn();
    const response = await readModelStream(streamOf(
      'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"world"},"finish_reason":"stop"}]}\n\n',
      "data: [DONE]\n\n"
    ), onDelta);
    expect(onDelta.mock.calls).toEqual([["Hello "], ["world"]]);
    expect(response.message).toEqual({ role:"assistant", content:"Hello world" });
    expect(response.finishReason).toBe("stop");
  });

  it("reassembles fragmented tool-call names and JSON arguments", async () => {
    const response = await readModelStream(streamOf(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"browser_","arguments":"{\\"url\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"open","arguments":"\\"https://example.com\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
      "data: [DONE]\n\n"
    ));
    expect(response.message.tool_calls).toEqual([{
      id:"call_1",
      type:"function",
      function:{ name:"browser_open", arguments:'{"url":"https://example.com"}' }
    }]);
    expect(response.finishReason).toBe("tool_calls");
  });

  it("fails closed when the provider closes without text or a tool call", async () => {
    await expect(readModelStream(streamOf("data: [DONE]\n\n"))).rejects.toThrow("MODEL_RESPONSE_EMPTY");
  });

  it("rejects malformed provider frames instead of accepting partial output", async () => {
    await expect(readModelStream(streamOf("data: {not-json}\n\n"))).rejects.toThrow("MODEL_STREAM_INVALID");
  });
  it("cancels the upstream reader when the owner stops the turn", async () => {
    let cancelled = false;
    const response = new Response(new ReadableStream<Uint8Array>({
      cancel() { cancelled = true; }
    }));
    const controller = new AbortController();
    const pending = readModelStream(response, undefined, controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow("AGENT_ABORTED");
    expect(cancelled).toBe(true);
  });
});
