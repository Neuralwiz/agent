export interface ModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  name?: string;
}
export interface ModelTool { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }
export interface ModelResponse { message: ModelMessage; finishReason: string }

export async function completeTurn(input: {
  apiKey: string;
  model: string;
  messages: ModelMessage[];
  tools: ModelTool[];
  signal?: AbortSignal;
}): Promise<ModelResponse> {
  if (!input.apiKey) throw new Error("MODEL_NOT_CONFIGURED");
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${input.apiKey}`, "content-type": "application/json" },
    signal: input.signal,
    body: JSON.stringify({
      model: input.model,
      messages: input.messages,
      tools: input.tools,
      tool_choice: "auto",
      parallel_tool_calls: false,
      temperature: 0.2,
      max_tokens: 1800
    })
  });
  if (!response.ok) {
    const code = response.status === 401 ? "MODEL_AUTH_FAILED" : response.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_UPSTREAM_FAILED";
    throw new Error(code);
  }
  const data = await response.json() as { choices?: Array<{ message?: ModelMessage; finish_reason?: string }> };
  const choice = data.choices?.[0];
  if (!choice?.message) throw new Error("MODEL_RESPONSE_EMPTY");
  return { message: choice.message, finishReason: choice.finish_reason || "unknown" };
}
