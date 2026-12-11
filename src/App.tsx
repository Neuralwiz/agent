import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ExternalLink, Globe2, LoaderCircle, Plus, ShieldCheck, Sparkles, Square, X } from "lucide-react";

type Message = { id: string; role: "user" | "assistant"; text: string; status?: string };
type Activity = { id: string; label: string; detail?: string };
type AgentEvent = { seq: number; kind: string; payload: Record<string, unknown> };
type BrowserPage = { url: string; title: string; excerpt: string; controls: string[]; phase: string; changed?: boolean };
const id = () => crypto.randomUUID().replace(/-/g, "");
const conversation = () => {
  const key = "agent.conversation.v1";
  let value = sessionStorage.getItem(key);
  if (!value) { value = id(); sessionStorage.setItem(key, value); }
  return value;
};
const friendlyError = (code: string) => ({
  CLOUDFLARE_ACCESS_REQUIRED: "Your secure session has expired. Sign in again to continue.",
  JOURNAL_SIGNING_KEY_NOT_CONFIGURED: "Agent is not fully configured yet.",
  MISSION_ALREADY_RUNNING: "A mission is already running in this conversation.",
  TURN_ALREADY_RECORDED: "That message was already processed. Start a new message.",
  BROWSER_SESSION_NOT_STARTED: "The browser session is no longer available. Ask Agent to reopen the page."
}[code] || code.replaceAll("_", " ").toLowerCase());

export default function App() {
  const [conversationId, setConversationId] = useState(conversation);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [page, setPage] = useState<BrowserPage | null>(null);
  const [liveViewUrl, setLiveViewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showActivity, setShowActivity] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/events?conversation=" + encodeURIComponent(conversationId))
      .then(async response => {
        if (!response.ok) return;
        const events = await response.json() as AgentEvent[];
        if (!active) return;
        const restored: Message[] = [];
        for (const event of events) {
          const payload = event.payload || {};
          if (event.kind === "mission.started" && typeof payload.goal === "string") {
            restored.push({ id: event.seq + "-user", role: "user", text: String(payload.goal) });
          } else if (event.kind === "assistant.message" && typeof payload.text === "string") {
            restored.push({ id: event.seq + "-assistant", role: "assistant", text: String(payload.text), status: String(payload.status || "completed") });
          } else if (event.kind === "browser.state" && typeof payload.url === "string") {
            setPage({
              url: String(payload.url),
              title: String(payload.title || new URL(String(payload.url)).hostname),
              excerpt: String(payload.excerpt || ""),
              controls: Array.isArray(payload.controls) ? payload.controls.filter((x): x is string => typeof x === "string").slice(0, 5) : [],
              phase: String(payload.phase || "observed"),
              changed: payload.stateChanged === true
            });
          }
        }
        setMessages(restored.slice(-80));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [conversationId]);

  useEffect(() => {
    const node = composerRef.current;
    if (!node) return;
    node.style.height = "0px";
    node.style.height = Math.min(node.scrollHeight, 160) + "px";
  }, [draft]);

  useEffect(() => {
    if (!busy) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  const handleEvent = (event: AgentEvent) => {
    const payload = event.payload || {};
    if (event.kind === "activity") {
      const label = String(payload.label || "Working");
      const detail = payload.detail ? String(payload.detail) : undefined;
      setActivities(previous => {
        if (previous.at(-1)?.label === label && previous.at(-1)?.detail === detail) return previous;
        return [...previous, { id: id(), label, detail }].slice(-6);
      });
    } else if (event.kind === "browser.state" && typeof payload.url === "string") {
      setPage({
        url: String(payload.url),
        title: String(payload.title || new URL(String(payload.url)).hostname),
        excerpt: String(payload.excerpt || ""),
        controls: Array.isArray(payload.controls) ? payload.controls.filter((x): x is string => typeof x === "string").slice(0, 5) : [],
        phase: String(payload.phase || "observed"),
        changed: payload.stateChanged === true
      });
    } else if (event.kind === "browser.liveview" && typeof payload.url === "string") {
      setLiveViewUrl(String(payload.url));
    } else if (event.kind === "assistant.message") {
      setMessages(previous => [...previous, { id: id(), role: "assistant", text: String(payload.text || ""), status: String(payload.status || "completed") }]);
      setActivities([]);
    } else if (event.kind === "mission.finished") {
      if (payload.status === "cancelled") {
        setMessages(previous => [...previous, { id: id(), role: "assistant", text: "I stopped the mission. Nothing further was attempted.", status: "cancelled" }]);
      }
      setActivities([]);
    } else if (event.kind === "mission.error") {
      setNotice(friendlyError(String(payload.code || "AGENT_RUNTIME_FAILED")));
      setActivities([]);
    }
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
  };

  const send = async (event?: FormEvent, override?: string) => {
    event?.preventDefault();
    const text = (override ?? draft).trim();
    if (!text || busy) return;
    setDraft("");
    setMessages(previous => [...previous, { id: id(), role: "user", text }]);
    setActivities([{ id: id(), label: "Understanding your request" }]);
    setNotice("");
    setLiveViewUrl("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/turn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, conversationId, turnId: id() }),
        signal: controller.signal
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({ error: "REQUEST_FAILED" }));
        throw new Error(String(data.error || "REQUEST_FAILED"));
      }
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
          const dataLine = frame.split(/\r?\n/).find(line => line.startsWith("data:"));
          if (!dataLine) continue;
          try { handleEvent(JSON.parse(dataLine.slice(5).trim()) as AgentEvent); } catch { /* malformed event is ignored */ }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setNotice(friendlyError(error instanceof Error ? error.message : "Something went wrong"));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      setActivities([]);
    }
  };

  const newConversation = () => {
    const next = id();
    sessionStorage.setItem("agent.conversation.v1", next);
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

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Agent home">
          <span className="brand-mark"><Sparkles size={16} strokeWidth={1.8} /></span>
          <span>agent</span>
          <span className="brand-divider" />
          <span className="brand-caption">YOUR WEB OPERATOR</span>
        </a>
        <div className="top-actions">
          <span className="secure-label"><ShieldCheck size={13} /> Private session</span>
          <button className="new-chat" onClick={newConversation} aria-label="New conversation" title="New conversation"><Plus size={16} /><span>New</span></button>
        </div>
      </header>

      <main className="workspace">
        <section className="conversation" aria-label="Conversation">
          <div className="thread">
            {messages.length === 0 && !busy && (
              <div className="welcome">
                <div className="welcome-orbit"><span /><Sparkles size={22} strokeWidth={1.35} /></div>
                <div className="eyebrow">A MORE CAPABLE WAY TO WORK</div>
                <h1>Where should we<br /><em>go from here?</em></h1>
                <p>Research the web, inspect a page, compare information or work through a task. One conversation, with real actions and honest results.</p>
                <div className="suggestions">
                  <button onClick={() => setDraft("Research the latest developments in AI agents and summarize the most important ideas.")}><Globe2 size={15} /> Research a topic</button>
                  <button onClick={() => setDraft("Open https://example.com and give me a concise overview of the page.")}><ArrowDown size={15} /> Explore a website</button>
                  <button onClick={() => setDraft("Help me compare two options. I will provide the links.")}><Sparkles size={15} /> Compare options</button>
                </div>
              </div>
            )}

            {messages.map(message => (
              <article key={message.id} className={"message " + message.role}>
                {message.role === "assistant" && <div className="assistant-avatar"><Sparkles size={14} /></div>}
                <div className="message-content">
                  {message.role === "assistant" && <div className="message-author">Agent <span>·</span> <span className="message-status">{message.status === "unknown" ? "Needs verification" : message.status === "waiting_owner" ? "Your input needed" : message.status === "cancelled" ? "Stopped" : "Response"}</span></div>}
                  <div className="message-text">{message.text}</div>
                </div>
              </article>
            ))}

            {activities.length > 0 && (
              <div className="activity-card" aria-live="polite">
                <div className="activity-head">
                  <span className="activity-indicator"><LoaderCircle size={13} /></span>
                  <span>{busy ? "Working on it" : "Activity"}</span>
                  <button onClick={() => setShowActivity(value => !value)} aria-label={showActivity ? "Collapse activity" : "Expand activity"}><ChevronDown size={14} className={showActivity ? "" : "collapsed"} /></button>
                </div>
                {showActivity && <div className="activity-list">
                  {activities.map((activity, index) => (
                    <div className={"activity-row" + (index === activities.length - 1 ? " active" : "")} key={activity.id}>
                      <span className="activity-dot">{index === activities.length - 1 && busy ? <span /> : <Check size={10} />}</span>
                      <span>{activity.label}</span>
                      {activity.detail && <span className="activity-detail">{activity.detail}</span>}
                    </div>
                  ))}
                </div>}
              </div>
            )}

            {notice && <div className="notice" role="alert"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss"><X size={14} /></button></div>}
            <div ref={endRef} />
          </div>

          <footer className="composer-wrap">
            <form className="composer" onSubmit={send}>
              <textarea
                ref={composerRef}
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onKeyDown={onComposerKeyDown}
                placeholder="Ask Agent to research, browse or take a closer look…"
                rows={1}
                aria-label="Message Agent"
              />
              <div className="composer-bottom">
                <div className="composer-hint"><span className="hint-dot" /> Grounded in real browser evidence</div>
                {busy ? (
                  <button type="button" className="send-button stop-button" onClick={stop} aria-label="Stop mission"><Square size={13} fill="currentColor" /></button>
                ) : (
                  <button type="submit" className="send-button" disabled={!draft.trim()} aria-label="Send message"><ArrowUp size={17} /></button>
                )}
              </div>
            </form>
            <div className="composer-footnote">Agent can make mistakes. Important actions always stay in your hands.</div>
          </footer>
        </section>

        {page && (
          <aside className="page-context" aria-label="Active browser session">
            <div className="page-context-head">
              <div className="page-context-label"><span className="browser-live-dot" /> LIVE BROWSER SESSION</div>
              <span className="page-context-state">{page.phase === "observed" ? "Observed" : "Active"}</span>
            </div>
            <div className="page-site">
              <div className="site-favicon"><Globe2 size={18} /></div>
              <div className="site-meta">
                <strong>{page.title || "Web page"}</strong>
                <span>{page.url}</span>
              </div>
              {liveViewUrl && <button className="open-live" onClick={() => window.open(liveViewUrl, "_blank", "noopener,noreferrer")} title="Open the live browser session"><ExternalLink size={15} /></button>}
            </div>
            {page.excerpt && <div className="page-excerpt">{page.excerpt}</div>}
            {page.controls.length > 0 && <div className="page-controls"><span>VISIBLE ELEMENTS</span>{page.controls.map((control, index) => <span className="control-chip" key={control + index}>{control}</span>)}</div>}
            <div className="page-context-foot">
              <span><ShieldCheck size={13} /> Read-only browser access</span>
              {liveViewUrl ? <button onClick={() => window.open(liveViewUrl, "_blank", "noopener,noreferrer")}>Take over browser <ExternalLink size={12} /></button> : <span>Live view unavailable</span>}
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}
