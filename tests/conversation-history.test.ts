import { describe, expect, it } from "vitest";
import { compactConversationHistory } from "../src/core/conversation-history";
import type { ModelMessage } from "../src/core/model";

describe("conversation history", () => {
  it("removes turn-scoped tool-call envelopes and tool replies", () => {
    const history: ModelMessage[] = [
      { role:"user", content:"Find the answer" },
      { role:"assistant", content:null, tool_calls:[{id:"call-1",type:"function",function:{name:"search_web",arguments:"{}"}}] },
      { role:"tool", tool_call_id:"call-1", name:"search_web", content:"large tool output" },
      { role:"assistant", content:"I found the answer." }
    ];
    expect(compactConversationHistory(history)).toEqual([
      { role:"user", content:"Find the answer" },
      { role:"assistant", content:"I found the answer." }
    ]);
  });

  it("keeps a bounded, complete conversational tail beginning with a user turn", () => {
    const history: ModelMessage[] = [];
    for (let index = 0; index < 8; index++) {
      history.push({ role:"user", content:"Question " + index });
      history.push({ role:"assistant", content:"Answer " + index });
    }
    const compacted = compactConversationHistory(history, 6);
    expect(compacted).toHaveLength(6);
    expect(compacted[0].role).toBe("user");
    expect(compacted.map(message => message.content)).toEqual([
      "Question 5","Answer 5","Question 6","Answer 6","Question 7","Answer 7"
    ]);
  });

  it("drops empty assistant tool-call placeholders", () => {
    expect(compactConversationHistory([
      { role:"assistant", content:null, tool_calls:[{id:"x",type:"function",function:{name:"web_read",arguments:"{}"}}] },
      { role:"user", content:"Next question" }
    ])).toEqual([{ role:"user", content:"Next question" }]);
  });
});
