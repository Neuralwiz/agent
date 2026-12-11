# Chat reliability

The chat pipeline is intentionally split into three outcomes:

1. **Conversation**: general questions and reasoning do not require a browser URL.
2. **Web research**: search and comparison requests may use the public web research tools without an owner-supplied URL.
3. **Direct browsing**: opening or inspecting a particular page requires an explicit public URL from the owner.

Tool-call messages and tool results are scoped to a single turn. Durable conversation history stores only user and final assistant text so a bounded history window cannot leave orphaned tool-call IDs for the model provider.

The independent mission review is advisory. If it times out, a conversational answer is retained. Evidence-requiring tasks remain unverified when the review is unavailable; a review failure must not erase a response that was already generated. Owner cancellation still stops the turn.

## Verification

- `tests/intent-routing.test.ts` covers research, general questions, and explicit page navigation.
- `tests/conversation-history.test.ts` covers tool-call compaction and bounded turn history.
- `tests/review-gate.test.ts` covers evidence-backed status downgrades.
