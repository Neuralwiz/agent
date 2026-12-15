import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUp, Plus, Square, Copy, Check, ExternalLink, Globe2, ShieldCheck, Sparkles, Command, LoaderCircle, LockKeyhole, ArrowUpRight } from "lucide-react";

type Message = { id: string; role: "user" | "assistant"; text: string; status?: string; review?: string };
type Activity = { id: string; label: string; detail?: string };
type AgentEvent = { seq: number; kind: string; payload: Record<string, unknown> };
type BrowserPage = { url: string; title: string; excerpt: string; controls: string[] };

const id = () => crypto.randomUUID().replace(/-/g, "");

function readableError(code: string) {
  const messages: Record<string, string> = {
    CLOUDFLARE_ACCESS_REQUIRED: "Your Cloudflare Access session is missing or expired. Sign in again, then retry.",
    JOURNAL_SIGNING_KEY_NOT_CONFIGURED: "The conversation journal is not configured on the server. The owner needs to check the Agent Worker secret.",
    JOURNAL_INTEGRITY_FAILED: "The conversation history failed its integrity check. No new answer was accepted.",
    JOURNAL_REVIEW_REQUIRED: "This conversation has reached its journal review limit. Start a new conversation to continue.",
    MODEL_NOT_CONFIGURED: "The AI model connection is not configured. The owner needs to check the model gateway key.",
    MODEL_AUTH_FAILED: "The model provider rejected the API key. The owner needs to check the xAI key used by the model gateway.",
    MODEL_RATE_LIMITED: "The model provider is rate-limiting requests. Wait a moment and retry.",
    MODEL_TIMEOUT: "The model took too long to answer. The turn was stopped safely; please retry.",
    MODEL_RESPONSE_EMPTY: "The model provider returned an empty response. Please retry.",
    MODEL_UPSTREAM_UNAVAILABLE: "The model provider could not be reached. Please retry in a moment.",
    MODEL_UPSTREAM_FAILED: "The AI service did not return a usable response. Please retry in a moment.",
    MISSION_ALREADY_RUNNING: "This conversation is already processing a message. Wait for it to finish, then retry.",
    MISSION_ACTION_BUDGET_EXCEEDED: "The task reached its safe action limit before it could finish.",
    TURN_ALREADY_RECORDED: "This message was already processed. Send it again as a new message if you still need help.",
    TURN_ALREADY_RUNNING: "This message is already being processed."
  };
  if (messages[code]) return messages[code];
  if (code.startsWith("BROWSER_")) return "The browser session could not complete that step. The task was stopped safely.";
  if (code.startsWith("MODEL_")) return "The AI service is temporarily unavailable. Please retry in a moment.";
  if (code.startsWith("MISSION_")) return "The task could not continue safely. Please try again with a new message.";
  return "Agent could not complete this message. Please retry. (" + code + ")";
}
const conversation = () => {
  const key = "agent.conversation.v1";
  try {
    let value = localStorage.getItem(key);
    if (!value) { value = id(); localStorage.setItem(key, value); }
    return value;
  } catch {
    let value = sessionStorage.getItem(key);
    if (!value) { value = id(); sessionStorage.setItem(key, value); }
    return value;
  }
};

function renderMarkdown(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/```([\s\S]*?)```/g, "<pre><code>$1</code></pre>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/^[-*] (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>)/gs, "<ul>$1</ul>")
    .replace(/\n/g, "<br />");
}

export default function App() {
  const [conversationId, setConversationId] = useState(conversation);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [page, setPage] = useState<BrowserPage | null>(null);
  const [liveViewUrl, setLiveViewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const reviewRef = useRef("");

  useEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = Math.min(textarea.scrollHeight, 160) + "px";
  }, [draft]);

  useEffect(() => {
    let active = true;
    void fetch("/api/events?conversation=" + encodeURIComponent(conversationId))
      .then(async response => {
        if (!response.ok) return;
        const events = await response.json() as AgentEvent[];
        if (!active) return;
        const restored: Message[] = [];
        let pendingReview = "";
        for (const event of events) {
          const payload = event.payload || {};
          if (event.kind === "mission.started" && typeof payload.goal === "string") {
            restored.push({ id: event.seq + "-user", role: "user", text: String(payload.goal) });
          } else if (event.kind === "mission.review") {
            pendingReview = typeof payload.summary === "string" ? payload.summary : "";
          } else if (event.kind === "assistant.message" && typeof payload.text === "string") {
            restored.push({ id: event.seq + "-assistant", role: "assistant", text: String(payload.text), status: String(payload.status || "completed"), review: pendingReview });
            pendingReview = "";
          } else if (event.kind === "browser.state" && typeof payload.url === "string") {
            setPage({ url:String(payload.url), title:String(payload.title || new URL(String(payload.url)).hostname), excerpt:String(payload.excerpt || ""), controls:Array.isArray(payload.controls) ? payload.controls.filter((item): item is string => typeof item === "string").slice(0,5) : [] });
          }
        }
        setMessages(restored.slice(-80));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [conversationId]);

  const handleEvent = (event: AgentEvent) => {
    const payload = event.payload || {};
    if (event.kind === "activity") {
      setActivities(previous => [...previous, { id: id(), label: String(payload.label || "Working"), detail: payload.detail ? String(payload.detail) : undefined }].slice(-8));
    } else if (event.kind === "browser.state" && typeof payload.url === "string") {
      setPage({ url:String(payload.url), title:String(payload.title || new URL(String(payload.url)).hostname), excerpt:String(payload.excerpt || ""), controls:Array.isArray(payload.controls) ? payload.controls.filter((item): item is string => typeof item === "string").slice(0,5) : [] });
    } else if (event.kind === "browser.liveview" && typeof payload.url === "string") {
      setLiveViewUrl(String(payload.url));
    } else if (event.kind === "mission.review") {
      reviewRef.current = typeof payload.summary === "string" ? payload.summary : "";
      setActivities(previous => [...previous, { id:id(), label:"Independent review", detail:String(payload.verdict || "review unavailable") }].slice(-8));
    } else if (event.kind === "assistant.delta" && typeof payload.delta === "string") {
      const streamId = "stream-" + String(payload.turnId || "active");
      const delta = payload.delta;
      setMessages(previous => {
        const index = previous.findIndex(message => message.id === streamId);
        if (index < 0) return [...previous, { id:streamId, role:"assistant", text:delta, status:"streaming" }];
        return previous.map((message, i) => i === index ? { ...message, text:message.text + delta } : message);
      });
    } else if (event.kind === "assistant.message") {
      const streamId = "stream-" + String(payload.turnId || "active");
      const completed = { id:streamId, role:"assistant" as const, text:String(payload.text || ""), status:String(payload.status || "completed"), review:reviewRef.current };
      setMessages(previous => {
        const index = previous.findIndex(message => message.id === streamId);
        if (index < 0) return [...previous, completed];
        return previous.map((message, i) => i === index ? completed : message);
      });
      reviewRef.current = "";
      setActivities([]);
    } else if (event.kind === "mission.finished") {
      if (payload.status === "cancelled") {
        setMessages(previous => [...previous, { id: id(), role: "assistant", text: "Stopped.", status: "cancelled" }]);
        setActivities([]);
      }
    } else if (event.kind === "mission.error") {
      const code = String(payload.code || "AGENT_RUNTIME_FAILED");
      setMessages(previous => [...previous, { id:id(), role:"assistant", text:readableError(code), status:"failed" }]);
      setNotice("");
      setActivities([]);
    }
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    setMessages(previous => [...previous, { id: id(), role: "user", text }]);
    setActivities([{ id: id(), label: "Thinking" }]);
    setNotice("");
    reviewRef.current = "";
    setLiveViewUrl("");
    setBusy(true);
    const controller = new AbortController();
    const turnId = id();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/turn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, conversationId, turnId }),
        signal: controller.signal
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({ error: "REQUEST_FAILED" }));
        throw new Error(String(data.error || "REQUEST_FAILED"));
      }
      let receivedAssistant = false;
      let receivedError = false;
      let receivedCancelled = false;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || "";
        for (const frame of frames) {
          const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
          if (!data) continue;
          try {
            const parsed = JSON.parse(data) as AgentEvent;
            if (parsed.kind === "assistant.message" && typeof parsed.payload?.text === "string" && parsed.payload.text.trim()) receivedAssistant = true;
            if (parsed.kind === "mission.error") receivedError = true;
            if (parsed.kind === "mission.finished" && parsed.payload?.status === "cancelled") receivedCancelled = true;
            handleEvent(parsed);
          } catch { /* ignore malformed frames */ }
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        const data = buffer.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
        if (data) {
          try {
            const parsed = JSON.parse(data) as AgentEvent;
            if (parsed.kind === "assistant.message" && typeof parsed.payload?.text === "string" && parsed.payload.text.trim()) receivedAssistant = true;
            if (parsed.kind === "mission.error") receivedError = true;
            if (parsed.kind === "mission.finished" && parsed.payload?.status === "cancelled") receivedCancelled = true;
            handleEvent(parsed);
          } catch { /* ignore malformed final frame */ }
        }
      }
      if (!receivedAssistant && !receivedError && !receivedCancelled) {
        // The stream can be interrupted after the Durable Object has already
        // persisted the answer. Recover this turn from its signed event journal.
        try {
          const recovery = await fetch("/api/events?conversation=" + encodeURIComponent(conversationId), { cache:"no-store" });
          if (recovery.ok) {
            const events = await recovery.json() as AgentEvent[];
            for (const recovered of events.filter(item => item.payload?.turnId === turnId)) {
              if (recovered.kind === "assistant.message" && typeof recovered.payload?.text === "string" && recovered.payload.text.trim()) receivedAssistant = true;
              if (recovered.kind === "mission.error") receivedError = true;
              if (recovered.kind === "mission.finished" && recovered.payload?.status === "cancelled") receivedCancelled = true;
              handleEvent(recovered);
            }
          }
        } catch { /* retain the explicit fallback below */ }
      }
      if (!receivedAssistant && !receivedError && !receivedCancelled) {
        setMessages(previous => [...previous, {
          id:id(),
          role:"assistant",
          text:"The connection ended before Agent returned a response. The task was not confirmed as complete. Please retry.",
          status:"failed"
        }]);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        const code = error instanceof Error ? error.message : "AGENT_RUNTIME_FAILED";
        setMessages(previous => [...previous, { id:id(), role:"assistant", text:readableError(code), status:"failed" }]);
        setNotice("");
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      setActivities([]);
    }
  };

  const newConversation = () => {
    const next = id();
    try { localStorage.setItem("agent.conversation.v1", next); } catch { sessionStorage.setItem("agent.conversation.v1", next); }
    setConversationId(next);
    setMessages([]);
    setActivities([]);
    setPage(null);
    setLiveViewUrl("");
    setNotice("");
  };

  const stop = async () => {
    try {
      const response = await fetch("/api/cancel?conversation=" + encodeURIComponent(conversationId), { method: "POST" });
      if (!response.ok) abortRef.current?.abort();
    } catch { abortRef.current?.abort(); }
  };

  const copyMessage = async (msgId: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(msgId);
    setTimeout(() => setCopied(null), 1400);
  };

  const suggestions = [
    "Research the best options for a task",
    "Compare products and verify the details",
    "Open a website and complete a workflow"
  ];

  return (
    <div className="app">
      <header className="top">
        <a className="brand-lockup" href="/" aria-label="Agent home">
          <span className="brand-mark"><Sparkles size={17} strokeWidth={1.8} /></span>
          <span className="brand-copy"><strong>agent</strong><small>WEB OPERATOR</small></span>
        </a>
        <div className="top-actions">
          <span className="connection-state"><i /> PRIVATE WORKSPACE</span>
          <span className="top-divider" />
          <button className="icon-btn new-chat" onClick={newConversation} aria-label="New conversation" title="New conversation">
            <Plus size={17} strokeWidth={1.8} /><span>New chat</span>
          </button>
        </div>
      </header>

      <main className="thread">
        {messages.length === 0 && !busy && (
          <div className="empty">
            <div className="empty-mark"><Sparkles size={25} strokeWidth={1.5} /></div>
            <div className="empty-eyebrow"><span /> YOUR WEB OPERATOR <b>·</b> READY WHEN YOU ARE</div>
            <h1>What can I take<br /><em>care of?</em></h1>
            <p>Give me a goal. I’ll research, navigate and take action<br className="desktop-break" /> while keeping you informed at every step.</p>
            <div className="suggestions">
              {suggestions.map(s => (
                <button key={s} className="suggestion" onClick={() => { setDraft(s); composerRef.current?.focus(); }}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(message => (
          <div key={message.id} className={"msg " + message.role}>
            <div className="bubble-wrap">
              {message.role === "assistant" ? (
                <div className="bubble" dangerouslySetInnerHTML={{ __html: renderMarkdown(message.text) }} />
              ) : (
                <div className="bubble">{message.text}</div>
              )}
              {message.role === "assistant" && message.text && (
                <button className="copy" onClick={() => copyMessage(message.id, message.text)} aria-label="Copy">
                  {copied === message.id ? <Check size={13} /> : <Copy size={13} />}
                </button>
              )}
              {message.role === "assistant" && message.review && (
                <div className="message-review"><ShieldCheck size={12} /><span>Independent review</span><span className="message-review-summary">{message.review}</span></div>
              )}
            </div>
          </div>
        ))}

        {activities.length > 0 && (
          <div className="run" role="status" aria-live="polite" aria-label="Agent activity"><div className="run-heading"><span className="run-heading-icon"><LoaderCircle size={14} /></span><span><strong>Working on your task</strong><small>Live activity · updates as the agent progresses</small></span><span className="run-live">LIVE</span></div><div className="run-timeline">
            {activities.map((a, i) => (
              <div key={a.id} className={"run-step" + (i === activities.length - 1 ? " current" : "")}>
                <span className="run-dot" />
                <span className="run-text">{a.label}{a.detail ? " · " + a.detail : ""}</span>
              </div>
            ))}
          </div></div>
        )}

        {page && (
          <aside className="page-context" aria-label="Active browser session">
            <div className="page-context-top">
              <span className="page-context-label"><span className="page-live-dot" /> LIVE BROWSER SESSION</span>
              <span className="page-context-secure"><LockKeyhole size={12} /> Session protected</span>
            </div>
            <div className="page-context-site">
              <span className="page-context-icon"><Globe2 size={17} /></span>
              <span className="page-context-meta"><strong>{page.title}</strong><small>{page.url}</small></span>
              {liveViewUrl && <button className="page-context-open" onClick={() => window.open(liveViewUrl, "_blank", "noopener,noreferrer")} aria-label="Open live browser"><ExternalLink size={15} /></button>}
            </div>
            {page.excerpt && <p className="page-context-excerpt">{page.excerpt}</p>}
            {page.controls.length > 0 && <div className="page-context-controls">{page.controls.map((control,index) => <span key={control + index}>{control}</span>)}</div>}
            {liveViewUrl && <button className="page-context-takeover" onClick={() => window.open(liveViewUrl, "_blank", "noopener,noreferrer")}>Open live browser <ArrowUpRight size={13} /></button>}
          </aside>
        )}

        {notice && <div className="notice" role="alert">{notice}</div>}
        <div ref={endRef} />
      </main>

      <footer className="composer">
        <form onSubmit={send}>
          <div className="composer-topline"><span><Command size={11} /> ASK AGENT</span><span>ENTER TO SEND <kbd>↵</kbd></span></div>
          <textarea
            ref={composerRef}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Describe what you want me to do…"
            aria-label="Message Agent"
            rows={1}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          {busy ? (
            <button type="button" className="send" onClick={stop} aria-label="Stop">
              <Square size={15} strokeWidth={2} />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!draft.trim()} aria-label="Send">
              <ArrowUp size={17} strokeWidth={2} />
            </button>
          )}
        </form>
        <div className="composer-footnote"><ShieldCheck size={11} /> Private session <span>·</span> You stay in control <span>·</span> <kbd>⇧</kbd><kbd>↵</kbd> for a new line</div>
      </footer>
    </div>
  );
}
