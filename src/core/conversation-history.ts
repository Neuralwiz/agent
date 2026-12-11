import type { ModelMessage } from "./model";

/**
 * Persist only conversational turns. Tool-call envelopes and tool replies are
 * scoped to the turn that created them; retaining a truncated tool exchange can
 * produce invalid provider history on the next message.
 */
export function compactConversationHistory(messages: ModelMessage[], limit = 24): ModelMessage[] {
  const conversational = messages
    .filter(message => message.role === "user" || message.role === "assistant")
    .filter(message => !(message.role === "assistant" && message.tool_calls?.length))
    .filter(message => typeof message.content === "string" && message.content.trim().length > 0)
    .map(message => ({ role:message.role, content:String(message.content) } as ModelMessage));
  const bounded = conversational.slice(-Math.max(2, Math.min(40, limit)));
  if (bounded[0]?.role === "assistant") bounded.shift();
  return bounded;
}
