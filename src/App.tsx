import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUp, Globe2, LockKeyhole, Plus, Settings2, ShieldCheck, Sparkles, Square, X } from "lucide-react";

type Message = { id:string; role:"user"|"assistant"; text:string; status?:string };
type Activity = { id:string; label:string; detail?:string };
type AgentEvent = { seq:number; kind:string; payload:Record<string,unknown> };

const id = () => crypto.randomUUID().replace(/-/g,"");
const conversation = () => {
  const key = "agent.conversation.v1";
  let value = sessionStorage.getItem(key);
  if (!value) { value = id(); sessionStorage.setItem(key,value); }
  return value;
};

export default function App() {
  const [conversationId,setConversationId] = useState(conversation);
  const [token,setToken] = useState("");
  const [showSettings,setShowSettings] = useState(false);
  const [draft,setDraft] = useState("");
  const [messages,setMessages] = useState<Message[]>([]);
  const [activities,setActivities] = useState<Activity[]>([]);
  const [busy,setBusy] = useState(false);
  const [liveView,setLiveView] = useState<string|null>(null);
  const [notice,setNotice] = useState("");
  const [missionStatus,setMissionStatus] = useState("ready");
  const abortRef = useRef<AbortController|null>(null);
  const endRef = useRef<HTMLDivElement|null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void fetch("/api/events?conversation="+encodeURIComponent(conversationId), {
      headers: { authorization:"Bearer "+token }
    }).then(async response => {
      if (!response.ok) return;
      const events = await response.json() as AgentEvent[];
      if (!active) return;
      const restored: Message[] = [];
      for (const event of events) {
        const payload = event.payload || {};
        if (event.kind === "mission.started" && typeof payload.goal === "string") {
          restored.push({id:event.seq+"-user",role:"user",text:String(payload.goal)});
        } else if (event.kind === "assistant.message" && typeof payload.text === "string") {
          restored.push({id:event.seq+"-assistant",role:"assistant",text:String(payload.text),status:String(payload.status||"completed")});
        }
      }
      setMessages(restored.slice(-80));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [token,conversationId]);

  const handleEvent = (event:AgentEvent) => {
    const payload = event.payload || {};
    if (event.kind === "activity") {
      setActivities(previous => [...previous,{id:id(),label:String(payload.label||"Working"),detail:payload.detail ? String(payload.detail):undefined}].slice(-7));
    } else if (event.kind === "browser.liveview") {
      if (typeof payload.url === "string") setLiveView(payload.url);
    } else if (event.kind === "browser.state") {
      if (payload.phase === "observed") setMissionStatus("observing");
    } else if (event.kind === "assistant.message") {
      setMessages(previous => [...previous,{id:id(),role:"assistant",text:String(payload.text||""),status:String(payload.status||"completed")}]);
      setMissionStatus(String(payload.status||"completed"));
      setActivities([]);
    } else if (event.kind === "mission.finished") {
      setMissionStatus(String(payload.status||"completed"));
      if (payload.status === "cancelled") {
        setMessages(previous => [...previous,{id:id(),role:"assistant",text:"Stopped. I did not mark the requested outcome as completed.",status:"cancelled"}]);
        setActivities([]);
      }
    } else if (event.kind === "mission.error") {
      setNotice(String(payload.code||"AGENT_RUNTIME_FAILED"));
      setMissionStatus("error");
    }
    requestAnimationFrame(() => endRef.current?.scrollIntoView({behavior:"smooth",block:"end"}));
  };

  const send = async (event?:FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    if (!token.trim()) { setShowSettings(true); setNotice("Add your private Agent access token to connect."); return; }
    setDraft("");
    setMessages(previous => [...previous,{id:id(),role:"user",text}]);
    setActivities([{id:id(),label:"Starting your mission",detail:"Connecting the conversation to the operator"}]);
    setNotice("");
    setBusy(true);
    setMissionStatus("running");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/turn",{
        method:"POST",
        headers:{"content-type":"application/json","authorization":"Bearer "+token},
        body:JSON.stringify({text,conversationId,turnId:id()}),
        signal:controller.signal
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(()=>({error:"REQUEST_FAILED"}));
        throw new Error(String(data.error||"REQUEST_FAILED"));
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const {value,done} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value,{stream:true});
        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";
        for (const frame of frames) {
          const dataLine = frame.split("\n").find(line=>line.startsWith("data: "));
          if (!dataLine) continue;
          try { handleEvent(JSON.parse(dataLine.slice(6)) as AgentEvent); } catch { /* malformed event is ignored, not treated as proof */ }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice(error instanceof Error ? error.message : "REQUEST_FAILED");
      setMissionStatus("unknown");
    } finally {
      setBusy(false);
      abortRef.current = null;
      setActivities([]);
    }
  };

  const newConversation = () => {
    const next = id();
    sessionStorage.setItem("agent.conversation.v1",next);
    setConversationId(next);
    setMessages([]);
    setActivities([]);
    setLiveView(null);
    setNotice("");
    setMissionStatus("ready");
  };

  const stop = async () => {
    try {
      const response = await fetch("/api/cancel?conversation="+encodeURIComponent(conversationId),{method:"POST",headers:{"authorization":"Bearer "+token}});
      if (!response.ok) abortRef.current?.abort();
    } catch { abortRef.current?.abort(); }
  };
  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" aria-label="Agent home"><span className="brand-mark"><Sparkles size={16}/></span><span>agent</span></a>
      <div className="topbar-right">
        <span className={"status-dot "+(busy?"active":"")} />
        <span className="status-label">{busy ? "Working" : missionStatus === "waiting_owner" ? "Waiting for you" : missionStatus === "unknown" ? "Needs review" : missionStatus === "cancelled" ? "Stopped" : missionStatus === "error" || missionStatus === "failed" ? "Error" : "Ready"}</span>
        <button className="new-chat-button" disabled={busy} onClick={newConversation}><Plus size={14}/> New chat</button>
        <button className="icon-button" aria-label="Settings" onClick={()=>setShowSettings(value=>!value)}><Settings2 size={17}/></button>
      </div>
    </header>

    <section className="conversation">
      {messages.length === 0 ? <div className="welcome">
        <div className="eyebrow"><span className="eyebrow-line"/> YOUR WEB OPERATOR</div>
        <h1>What should I<br/><span>take care of?</span></h1>
        <p>Inspect public websites, navigate within them and make sense of what matters.<br/>One conversation. One capable operator.</p>
        <div className="suggestions">
          {["Open example.com and summarize the homepage","Read an article URL I share and extract the key points","Inspect a website I share and find usability issues"].map(item=><button key={item} onClick={()=>setDraft(item)}>{item}<ArrowUp size={14}/></button>)}
        </div>
      </div> : <div className="message-list">
        {messages.map(message=><article key={message.id} className={"message "+message.role}>
          <div className="message-avatar">{message.role==="assistant"?<Sparkles size={15}/>:<span>YOU</span>}</div>
          <div className="message-body">
            <div className="message-author">{message.role==="assistant"?"Agent":"You"}</div>
            <div className="message-text">{message.text}</div>
            {message.status && message.role==="assistant" && <div className="message-status"><ShieldCheck size={12}/>{message.status==="completed"?"Turn complete":message.status==="waiting_owner"?"Waiting for you":"Not verified"}</div>}
          </div>
        </article>)}
        {busy && <div className="message assistant"><div className="message-avatar"><Sparkles size={15}/></div><div className="message-body"><div className="message-author">Agent</div><div className="activity-stack">{activities.map(item=><div className="activity" key={item.id}><span className="activity-pulse"/><span>{item.label}</span>{item.detail&&<small>{item.detail}</small>}</div>)}</div></div></div>}
      </div>}
      {notice && <div className="notice"><span>{notice}</span><button onClick={()=>setNotice("")} aria-label="Dismiss"><X size={14}/></button></div>}
      {liveView && <div className="live-card"><div className="live-icon"><Globe2 size={17}/></div><div><strong>Live browser session</strong><small>Temporary access · expires shortly</small></div><a href={liveView} target="_blank" rel="noreferrer">Open live view ↗</a></div>}
      <div ref={endRef}/>
    </section>

    <footer className="composer-wrap">
      <div className="composer">
        <form onSubmit={send}>
          <textarea value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();void send();}}} placeholder="Tell Agent what you need..." rows={1} maxLength={12000}/>
          <div className="composer-bottom">
            <div className="composer-hints"><span><Globe2 size={13}/> Browser access</span><span><LockKeyhole size={12}/> Owner controlled</span></div>
            {busy ? <button type="button" className="send-button stop-button" onClick={stop}><Square size={13}/></button> : <button type="submit" className="send-button" disabled={!draft.trim()}><ArrowUp size={18}/></button>}
          </div>
        </form>
      </div>
      <div className="footer-note">Agent can browse public websites. Sensitive or consequential actions stay under your control.</div>
    </footer>

    {showSettings && <div className="settings-backdrop" onClick={()=>setShowSettings(false)}>
      <section className="settings-panel" onClick={event=>event.stopPropagation()}>
        <div className="settings-head"><div><span className="eyebrow">CONNECTION</span><h2>Operator access</h2></div><button className="icon-button" onClick={()=>setShowSettings(false)}><X size={17}/></button></div>
        <p>Enter the private owner token configured for this Agent deployment. It stays in this tab's memory and is never saved to local storage.</p>
        <label htmlFor="owner-token">Owner access token</label>
        <input id="owner-token" type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)} placeholder="Paste your token"/>
        <div className="settings-foot"><span><LockKeyhole size={13}/> Private connection</span><button onClick={()=>setShowSettings(false)}>Done</button></div>
      </section>
    </div>}
  </main>;
}
