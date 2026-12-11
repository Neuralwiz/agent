import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, CircleStop, Command, Compass, Globe2, LockKeyhole, MessageCircle, MoreHorizontal, Plus, RefreshCw, ShieldCheck, Sparkles, SquareArrowOutUpRight, X } from "lucide-react";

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
  const [showSettings,setShowSettings] = useState(false);\n  const [chatOpen,setChatOpen] = useState(true);\n  const [address,setAddress] = useState("");\n  const [browserError,setBrowserError] = useState(false);
  const [draft,setDraft] = useState("");
  const [messages,setMessages] = useState<Message[]>([]);
  const [activities,setActivities] = useState<Activity[]>([]);
  const [busy,setBusy] = useState(false);
  const [liveView,setLiveView] = useState<string|null>(null);
  const [notice,setNotice] = useState("");
  const [missionStatus,setMissionStatus] = useState("ready");
  const abortRef = useRef<AbortController|null>(null);
  const endRef = useRef<HTMLDivElement|null>(null);\n  const composerRef = useRef<HTMLTextAreaElement|null>(null);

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
      if (typeof payload.url === "string") { setLiveView(payload.url); setBrowserError(false); }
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

  const openAddress = (event?:FormEvent) => {\n    event?.preventDefault();\n    const value = address.trim();\n    if (!value) return;\n    const url = /^https?:\\/\\//i.test(value) ? value : "https://"+value;\n    setAddress(url);\n    setDraft("Open "+url+" and show me the page.");\n    setChatOpen(true);\n    requestAnimationFrame(() => composerRef.current?.focus());\n  };\n\n  const stop = async () => {
    try {
      const response = await fetch("/api/cancel?conversation="+encodeURIComponent(conversationId),{method:"POST",headers:{"authorization":"Bearer "+token}});
      if (!response.ok) abortRef.current?.abort();
    } catch { abortRef.current?.abort(); }
  };
  const statusLabel = busy ? "Working" : missionStatus === "waiting_owner" ? "Needs you" : missionStatus === "unknown" ? "Review" : missionStatus === "error" || missionStatus === "failed" ? "Issue" : "Ready";
  return <main className="browser-shell">
    <header className="browser-topbar">
      <a className="brand" href="/" aria-label="Agent home"><span className="brand-mark"><Sparkles size={15}/></span><span>agent</span></a>
      <div className="topbar-status"><span className={"status-dot "+(busy?"active":"")}/><span>{statusLabel}</span></div>
      <div className="topbar-actions"><button className="chrome-icon" aria-label="New chat" onClick={newConversation}><Plus size={17}/></button><button className="chrome-icon" aria-label="Settings" onClick={()=>setShowSettings(true)}><MoreHorizontal size={19}/></button></div>
    </header>
    <form className="address-bar" onSubmit={openAddress}>
      <LockKeyhole size={13} className="address-lock"/><input aria-label="Website address" value={address} onChange={event=>setAddress(event.target.value)} placeholder="Search or enter address" inputMode="url" autoCapitalize="none" autoCorrect="off"/>
      {address && <button type="button" className="address-clear" onClick={()=>setAddress("")} aria-label="Clear address"><X size={14}/></button>}
      <button type="submit" className="address-go" aria-label="Open address"><ArrowUp size={15}/></button>
    </form>
    <section className="web-stage" aria-label="Browser view">
      {liveView && !browserError ? <>
        <iframe className="live-browser-frame" src={liveView} title="Live browser session" onError={()=>setBrowserError(true)} allow="clipboard-read; clipboard-write; fullscreen"/>
        <div className="live-view-caption"><span className="live-dot"/><span>Live browser session</span><a href={liveView} target="_blank" rel="noreferrer">Open separately <SquareArrowOutUpRight size={12}/></a></div>
      </> : browserError ? <div className="frame-fallback"><Globe2 size={22}/><strong>Open the live browser</strong><p>This page does not allow an embedded preview.</p><a href={liveView||"#"} target="_blank" rel="noreferrer">Open live browser <SquareArrowOutUpRight size={14}/></a></div> : <div className="browser-home">
        <div className="home-orbit orbit-one"/><div className="home-orbit orbit-two"/>
        <div className="home-content"><div className="home-mark"><Compass size={23}/></div><div className="home-kicker">A CLEARER WAY THROUGH THE WEB</div>
          <h1>{messages.length ? "Your next move." : "Where to?"}</h1><p>{messages.length ? "Your browser stays ready while Agent works alongside you." : "A browser with an operator built in."}</p>
          <form className="home-search" onSubmit={openAddress}><Globe2 size={17}/><input aria-label="Search the web" value={address} onChange={event=>setAddress(event.target.value)} placeholder="Enter a website or search the web"/><button type="submit" aria-label="Go"><ArrowUp size={17}/></button></form>
          <div className="home-shortcuts"><button onClick={()=>{setDraft("Find and summarize the most important news today.");setChatOpen(true);}}><span className="shortcut-icon"><Globe2 size={15}/></span><span>Explore the web</span></button><button onClick={()=>{setDraft("Compare these websites and tell me what matters.");setChatOpen(true);}}><span className="shortcut-icon"><Command size={15}/></span><span>Research something</span></button></div>
        </div><div className="home-footnote"><ShieldCheck size={13}/> Private by design <span/> You stay in control</div>
      </div>}
    </section>
    <section className={"chat-dock "+(chatOpen?"is-open":"is-closed")} aria-label="Agent conversation">
      <button className="dock-grabber" aria-label={chatOpen?"Collapse chat":"Expand chat"} onClick={()=>setChatOpen(value=>!value)}><span/></button>
      <div className="dock-heading">
        <button className="dock-title" onClick={()=>setChatOpen(value=>!value)}><span className="agent-avatar"><Sparkles size={14}/></span><span><strong>Agent</strong><small>{busy?"Working on your request":messages.length?"Your conversation":"Ready when you are"}</small></span><ChevronDown size={15} className="dock-chevron"/></button>
        <div className="dock-tools">{busy&&<span className="working-pill"><i/> Working</span>}<button className="dock-tool" aria-label="New conversation" onClick={newConversation}><Plus size={16}/></button><button className="dock-tool" aria-label="Close chat" onClick={()=>setChatOpen(false)}><X size={16}/></button></div>
      </div>
      {chatOpen && <>
        <div className="chat-scroll">
          {messages.length===0 ? <div className="chat-welcome"><div className="welcome-greeting">Good to see you.</div><p>Tell me what you want to find, understand or get done on the web.</p>
            <div className="prompt-chips"><button onClick={()=>setDraft("Visit a website and give me a concise overview.")}>Explore a website <ArrowUp size={12}/></button><button onClick={()=>setDraft("Research this topic and compare reliable sources.")}>Research a topic <ArrowUp size={12}/></button></div>
          </div> : <div className="message-list">
            {messages.map(message=><article key={message.id} className={"message "+message.role}>
              <div className="message-avatar">{message.role==="assistant"?<Sparkles size={13}/>:<span>YOU</span>}</div><div className="message-body">
                <div className="message-meta"><span>{message.role==="assistant"?"Agent":"You"}</span>{message.status&&message.role==="assistant"&&<span className="message-status"><Check size={11}/>{message.status==="completed"?"Finished":message.status==="waiting_owner"?"Waiting for you":"Unverified"}</span>}</div>
                <div className="message-text">{message.text}</div>
              </div></article>)}
            {busy&&<article className="message assistant live-message"><div className="message-avatar"><Sparkles size={13}/></div><div className="message-body"><div className="message-meta"><span>Agent</span><span className="live-writing">LIVE</span></div><div className="activity-stream">
              {activities.length?activities.map((item,index)=><div className={"activity "+(index===activities.length-1?"current":"")} key={item.id}><span className="activity-marker"/><span className="activity-copy"><strong>{item.label}</strong>{item.detail&&<small>{item.detail}</small>}</span></div>):<div className="activity current"><span className="activity-marker"/><span className="activity-copy"><strong>Thinking through the next step</strong><small>Waiting for the next execution event</small></span></div>}
            </div></div></article>}
            <div ref={endRef}/>
          </div>}
          {notice&&<div className="notice"><span>{notice}</span><button onClick={()=>setNotice("")} aria-label="Dismiss"><X size={13}/></button></div>}
        </div>
        <div className="composer-wrap"><div className="composer"><form onSubmit={send}>
          <textarea ref={composerRef} value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();void send();}}} placeholder="Ask Agent anything..." rows={1} maxLength={12000}/>
          <div className="composer-bottom"><div className="composer-hints"><span><Globe2 size={12}/> Web access</span><span><LockKeyhole size={11}/> Private</span></div>
            {busy?<button type="button" className="send-button stop-button" onClick={stop} aria-label="Stop"><CircleStop size={16}/></button>:<button type="submit" className="send-button" disabled={!draft.trim()} aria-label="Send"><ArrowUp size={17}/></button>}
          </div></form></div><div className="footer-note">Agent can browse public websites. Sensitive actions stay under your control.</div></div>
      </>}
    </section>
    <nav className="bottom-toolbar" aria-label="Browser controls">
      <button aria-label="Back" disabled><ArrowLeft size={18}/></button><button aria-label="Forward" disabled><ArrowRight size={18}/></button>
      <button aria-label="Refresh" onClick={()=>{if(liveView)setBrowserError(false);}}><RefreshCw size={17}/></button>
      <button className={chatOpen?"toolbar-active":""} aria-label="Agent chat" onClick={()=>setChatOpen(value=>!value)}><MessageCircle size={18}/>{messages.length>0&&<i/>}</button><button aria-label="New tab" onClick={newConversation}><Plus size={19}/></button>
    </nav>
    {showSettings&&<div className="settings-backdrop" onClick={()=>setShowSettings(false)}><section className="settings-panel" onClick={event=>event.stopPropagation()}>
      <div className="settings-head"><div><span className="settings-kicker">CONNECTION</span><h2>Operator access</h2></div><button className="chrome-icon" onClick={()=>setShowSettings(false)} aria-label="Close settings"><X size={17}/></button></div>
      <p>Connect your private Agent deployment. Your access token stays in this tab's memory and is never saved to local storage.</p>
      <label htmlFor="owner-token">Owner access token</label><input id="owner-token" type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)} placeholder="Paste your token"/>
      <div className="settings-foot"><span><LockKeyhole size={13}/> Private connection</span><button onClick={()=>setShowSettings(false)}>Done</button></div>
    </section></div>}
  </main>;
