import type { BrowserObservation, BrowserRunBinding } from "./contracts";
import { assertHostAllowed, assertReadOnlyAction, normalizePublicUrl, sanitizeUntrustedText } from "./security";

type WorkerWebSocket = WebSocket & { accept(): void };
type SocketResponse = Response & { webSocket?: WorkerWebSocket };
type CdpMessage = { id?: number; result?: unknown; error?: { message?: string } };

export interface BrowserSessionStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
}
export interface BrowserRunOptions {
  binding: BrowserRunBinding;
  storage: BrowserSessionStore;
  allowedHosts: string[];
  ownerGoal: string;
  onSession?(id: string): Promise<void>;
}

const SESSION_KEY = "agent:browser-session:v1";
const SESSION_HOSTS_KEY = "agent:browser-session-hosts:v1";
const SELECTED_TAB_KEY = "agent:browser-selected-tab:v1";
const OBSERVE_SCRIPT = `(() => {
  const visible = (e) => { const r=e.getBoundingClientRect(), s=getComputedStyle(e); return r.width>1 && r.height>1 && s.display!=="none" && s.visibility!=="hidden"; };
  const clean = (s) => String(s||"").replace(/\\s+/g," ").trim().slice(0,120);
  const controls = [...document.querySelectorAll("button,a,input,textarea,select,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=combobox],[role=textbox]")].filter(visible).slice(0,80).map((e) => {
    const type=(e.getAttribute("type")||"").toLowerCase();
    const name=clean(e.getAttribute("aria-label")||e.getAttribute("placeholder")||e.innerText||e.getAttribute("title")||e.getAttribute("name"));
    if (!name || /password|passcode|token|secret|api.?key|otp|one.?time|bank.?id|card|cvv|cvc|ssn|social.?security|tax.?id|passport|national.?id|account.?number|iban|swift|routing|security.?code|date.?of.?birth|\\bdob\\b|email|phone|mobile|telephone|street.?address|postcode|zip.?code/i.test(name+" "+type) || type==="password" || type==="hidden") return null;
    const tag=e.tagName.toLowerCase(), role=tag==="a"||e.getAttribute("role")==="link"?"link":tag==="input"||tag==="textarea"||tag==="select"||["textbox","combobox"].includes(e.getAttribute("role"))?"field":"button";
    return {role,name,enabled:!e.disabled,visible:true,filled:(tag==="input"||tag==="textarea")?Boolean(e.value):false};
  }).filter(Boolean);
  return {url:location.href,title:document.title,text:(document.body?.innerText||"").slice(0,6500),controls,scrollY:window.scrollY,scrollHeight:document.documentElement?.scrollHeight||0};
})()`;

export class BrowserRunClient {
  readonly #binding: BrowserRunBinding;
  readonly #storage: BrowserSessionStore;
  readonly #allowedHosts: string[];
  readonly #ownerGoal: string;
  readonly #onSession?: (id: string) => Promise<void>;
  #nextId = 0;

  constructor(options: BrowserRunOptions) {
    this.#binding = options.binding;
    this.#storage = options.storage;
    this.#allowedHosts = options.allowedHosts;
    this.#ownerGoal = options.ownerGoal;
    this.#onSession = options.onSession;
  }

  async #sessionId(): Promise<string | null> {
    const value = await this.#storage.get(SESSION_KEY);
    if (typeof value !== "string" || value.length >= 200) return null;
    const session = await this.#binding.getSession(value);
    if (session === null) {
      await this.#storage.put(SESSION_KEY, null);
      return null;
    }
    return value;
  }

  async #connect<T>(sessionId: string, operation: (socket: WebSocket) => Promise<T>): Promise<T> {
    const targets = await this.#binding.devtools.listTargets(sessionId);
    const selectedTargetId = await this.#storage.get(SELECTED_TAB_KEY);
    const target = (typeof selectedTargetId === "string" ? targets.find(item => item.type === "page" && item.id === selectedTargetId) : undefined)
      || targets.find(item => item.type === "page");
    if (!target) throw new Error("BROWSER_PAGE_TARGET_UNAVAILABLE");
    const connection = await this.#binding.connectSession(sessionId, { targetId: target.id });
    const response = await connection.webSocket.fetch("https://browser-binding.invalid", { headers: { Upgrade: "websocket" } }) as SocketResponse;
    if (!response.webSocket) throw new Error("BROWSER_CDP_SOCKET_UNAVAILABLE");
    const socket = response.webSocket;
    socket.accept();
    const guard = (event: MessageEvent) => {
      let message: { method?:string; params?:{ requestId?:string; request?:{ url?:string; method?:string } } };
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.method !== "Fetch.requestPaused" || !message.params?.requestId) return;
      const request = message.params.request || {};
      let allowed = ["GET","HEAD","OPTIONS"].includes(String(request.method || "").toUpperCase());
      try {
        const url = new URL(String(request.url || ""));
        if (url.protocol === "data:" || url.protocol === "blob:" || url.protocol === "about:") allowed = true;
        else {
          const hostAllowed = this.#allowedHosts.some(host => url.hostname === host || url.hostname.endsWith("." + host));
          allowed = allowed && hostAllowed && !url.username && !url.password && !url.port;
        }
      } catch { allowed = false; }
      void this.#command(socket, allowed ? "Fetch.continueRequest" : "Fetch.failRequest",
        allowed ? { requestId:message.params.requestId } : { requestId:message.params.requestId, errorReason:"BlockedByClient" }
      ).catch(() => undefined);
    };
    socket.addEventListener("message", guard);
    try {
      await this.#command(socket, "Fetch.enable", { patterns:[{ urlPattern:"*", requestStage:"Request" }] });
      return await operation(socket);
    } finally {
      socket.removeEventListener("message", guard);
      try { socket.close(1000, "command complete"); } catch { /* already closed */ }
    }
  }

  async #command<T>(socket: WebSocket, method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.#nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error("BROWSER_CDP_TIMEOUT")); }, 12_000);
      const cleanup = () => { clearTimeout(timer); socket.removeEventListener("message", onMessage); socket.removeEventListener("close", onClose); };
      const onClose = () => { cleanup(); reject(new Error("BROWSER_CDP_DISCONNECTED")); };
      const onMessage = (event: MessageEvent) => {
        let message: CdpMessage;
        try { message = JSON.parse(String(event.data)) as CdpMessage; } catch { return; }
        if (message.id !== id) return;
        cleanup();
        if (message.error) reject(new Error("BROWSER_CDP_COMMAND_FAILED"));
        else resolve(message.result as T);
      };
      socket.addEventListener("message", onMessage);
      socket.addEventListener("close", onClose);
      try { socket.send(JSON.stringify({ id, method, params })); }
      catch { cleanup(); reject(new Error("BROWSER_CDP_SEND_FAILED")); }
    });
  }

  async #waitForLifecycle(socket: WebSocket, timeoutMs = 2_500): Promise<void> {
    await new Promise<void>(resolve => {
      const finish = () => { clearTimeout(timer); socket.removeEventListener("message", listener); resolve(); };
      const listener = (event:MessageEvent) => {
        try {
          const message = JSON.parse(String(event.data)) as {method?:string};
          if (message.method === "Page.domContentEventFired" || message.method === "Page.loadEventFired") finish();
        } catch { /* non-JSON CDP frame */ }
      };
      const timer = setTimeout(finish,timeoutMs);
      socket.addEventListener("message",listener);
    });
  }

  async #evaluate<T>(socket: WebSocket, expression: string): Promise<T> {
    const response = await this.#command<{ result?: { value?: T; exceptionDetails?: unknown } }>(socket, "Runtime.evaluate", {
      expression, returnByValue: true, awaitPromise: true, userGesture: true
    });
    if (response?.result?.exceptionDetails) throw new Error("BROWSER_PAGE_EVALUATION_FAILED");
    return response?.result?.value as T;
  }

  async open(rawUrl: string): Promise<{ observation: BrowserObservation; liveViewUrl: string | null }> {
    const url = normalizePublicUrl(rawUrl);
    assertHostAllowed(url, this.#allowedHosts);
    let sessionId = await this.#sessionId();
    const priorHosts = await this.#storage.get(SESSION_HOSTS_KEY);
    const priorHostList = Array.isArray(priorHosts) ? priorHosts.filter((host): host is string => typeof host === "string") : [];
    if (sessionId && this.#allowedHosts.some(host => !priorHostList.includes(host))) {
      // Browser Run guardrails are fixed at acquisition. Expand scope only by replacing the session.
      await this.#binding.closeSession(sessionId);
      await this.#storage.put(SESSION_KEY, null);
      sessionId = null;
    }
    if (!sessionId) {
      // Persist the provider ID immediately. If the response is ambiguous, never blindly create a second session.
      const created = await this.#binding.acquire({
        keepAlive: 600_000,
        targets: true,
        guardrails: { allowedDomains: this.#allowedHosts.flatMap(host => [host, "*." + host]) }
      });
      if (!created?.sessionId) throw new Error("BROWSER_SESSION_ID_MISSING");
      sessionId = created.sessionId;
      await this.#storage.put(SESSION_KEY, sessionId);
      await this.#storage.put(SESSION_HOSTS_KEY, this.#allowedHosts);
      await this.#onSession?.(sessionId);
    }
    await this.#connect(sessionId, async socket => {
      await this.#command(socket, "Page.enable");
      await this.#command(socket, "Runtime.enable");
      const loaded = this.#waitForLifecycle(socket);
      await this.#command(socket, "Page.navigate", { url: url.href });
      await loaded;
    });
    const observation = await this.observe();
    let liveViewUrl: string | null = null;
    try {
      const targets = await this.#binding.devtools.listTargets(sessionId, { liveViewUrlExpiresInMs: 60_000 });
      const target = targets.find(item => item.type === "page");
      if (target) {
        const view = await this.#binding.getLiveView(sessionId, { targetId: target.id, mode: "devtools" });
        liveViewUrl = view.devtoolsFrontendUrl || null;
      }
    } catch { /* Live View is optional; the browser task remains real. */ }
    return { observation, liveViewUrl };
  }

  async observe(): Promise<BrowserObservation> {
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    const raw = await this.#connect(sessionId, socket => this.#evaluate<{
      url: string; title: string; text: string;
      controls: BrowserObservation["controls"]; scrollY:number; scrollHeight:number;
    }>(socket, OBSERVE_SCRIPT));
    const url = normalizePublicUrl(raw.url);
    assertHostAllowed(url, this.#allowedHosts);
    return {
      url: url.origin + url.pathname,
      title: sanitizeUntrustedText(raw.title, 180),
      text: sanitizeUntrustedText(raw.text, 6500),
      controls: Array.isArray(raw.controls) ? raw.controls.slice(0, 80).map(item => ({
        role: item.role, name: sanitizeUntrustedText(item.name, 120), enabled: item.enabled === true, visible: item.visible === true, filled:item.filled === true
      })) : [],
      scrollY:Number.isFinite(raw.scrollY) ? raw.scrollY : 0,
      scrollHeight:Number.isFinite(raw.scrollHeight) ? raw.scrollHeight : 0,
      observedAt: new Date().toISOString()
    };
  }

  async click(label: string): Promise<BrowserObservation> {
    assertReadOnlyAction(label, "click");
    if (!label.trim() || label.length > 120) throw new Error("BROWSER_TARGET_LABEL_INVALID");
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    const script = `(() => {
      const wanted=${JSON.stringify(label.trim().toLocaleLowerCase())};
      const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.display!=="none"&&s.visibility!=="hidden"};
      const norm=s=>String(s||"").replace(/\\s+/g," ").trim().toLocaleLowerCase();
      const nodes=[...document.querySelectorAll("button,a,[role=button],[role=link],[role=tab],summary")].filter(visible);
      const node=nodes.find(e=>norm(e.innerText||e.getAttribute("aria-label")||e.getAttribute("title"))===wanted);
      if(!node||node.disabled)return {ok:false,reason:"TARGET_NOT_FOUND"};
      const submits = node.matches('input[type="submit"],button[type="submit"]') || (node.closest("form") && node.tagName==="BUTTON" && node.type!=="button");
      return {ok:true,href:node.href||null,submits:!!submits};
    })()`;
    const result = await this.#connect(sessionId, socket => this.#evaluate<{ok:boolean;reason?:string;href?:string|null;submits?:boolean}>(socket, script));
    if (!result?.ok) throw new Error(result?.reason || "BROWSER_CLICK_NOT_PERFORMED");
    if (result.submits) throw new Error("OWNER_APPROVAL_REQUIRED:FORM_SUBMISSION");
    if (result.href) {
      const target = normalizePublicUrl(result.href);
      assertHostAllowed(target, this.#allowedHosts);
    }
    const clickScript = `(() => {
      const wanted=${JSON.stringify(label.trim().toLocaleLowerCase())};
      const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.display!=="none"&&s.visibility!=="hidden"};
      const norm=s=>String(s||"").replace(/\\s+/g," ").trim().toLocaleLowerCase();
      const nodes=[...document.querySelectorAll("button,a,[role=button],[role=link],[role=tab],summary")].filter(visible);
      const node=nodes.find(e=>norm(e.innerText||e.getAttribute("aria-label")||e.getAttribute("title"))===wanted);
      if(!node||node.disabled)return false;
      const submits=node.matches('input[type="submit"],button[type="submit"]') || (node.closest("form") && node.tagName==="BUTTON" && node.type!=="button");
      if(submits)return false;
      node.click(); return true;
    })()`;
    const clicked = await this.#connect(sessionId, socket => this.#evaluate<boolean>(socket, clickScript));
    if (!clicked) throw new Error("BROWSER_CLICK_NOT_PERFORMED");
    return this.observe();
  }

  async fill(field: string, value: string): Promise<BrowserObservation> {
    if (!field.trim() || field.length > 100 || !value || value.length > 500) throw new Error("BROWSER_FILL_ARGUMENT_INVALID");
    if (/password|passcode|secret|token|api.?key|otp|bank.?id|card|cvv|cvc/i.test(field)) throw new Error("BROWSER_SENSITIVE_FIELD_BLOCKED");
    const owner = this.#ownerGoal.toLocaleLowerCase();
    if (!owner.includes(field.toLocaleLowerCase()) || !owner.includes(value.toLocaleLowerCase())) throw new Error("BROWSER_FILL_NOT_EXPLICITLY_AUTHORED");
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    const script = `(() => {
      const wanted=${JSON.stringify(field.trim().toLocaleLowerCase())}, value=${JSON.stringify(value)};
      const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>1&&r.height>1&&s.display!=="none"&&s.visibility!=="hidden"};
      const norm=s=>String(s||"").replace(/\\s+/g," ").trim().toLocaleLowerCase();
      const fields=[...document.querySelectorAll("input:not([type=password]):not([type=hidden]):not([type=file]),textarea")].filter(visible);
      const el=fields.find(e=>[e.name,e.id,e.placeholder,e.getAttribute("aria-label"),...(e.labels||[]).map(l=>l.innerText)].some(x=>norm(x)===wanted));
      if(!el||el.disabled||el.readOnly)return {ok:false};
      const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value")?.set;
      setter?.call(el,value); el.dispatchEvent(new Event("input",{bubbles:true})); el.dispatchEvent(new Event("change",{bubbles:true}));
      return {ok:true};
    })()`;
    const result = await this.#connect(sessionId, socket => this.#evaluate<{ok:boolean}>(socket, script));
    if (!result?.ok) throw new Error("BROWSER_FIELD_NOT_FOUND_OR_NOT_EDITABLE");
    return this.observe();
  }

  async scroll(direction: "up" | "down"): Promise<BrowserObservation> {
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    await this.#connect(sessionId, socket => this.#command(socket, "Runtime.evaluate", {
      expression: `window.scrollBy({top:${direction === "down" ? 640 : -640},behavior:"instant"})`
    }));
    return this.observe();
  }

  async back(): Promise<BrowserObservation> {
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    await this.#connect(sessionId, async socket => {
      const history = await this.#command<{currentIndex:number;entries:Array<{id:number}>}>(socket, "Page.getNavigationHistory");
      if (history.currentIndex > 0) await this.#command(socket, "Page.navigateToHistoryEntry", { entryId: history.entries[history.currentIndex - 1].id });
    });
    return this.observe();
  }

  async listTabs(): Promise<Array<{ id:string; title:string; url:string; active:boolean }>> {
    const sessionId = await this.#sessionId();
    if (!sessionId) throw new Error("BROWSER_SESSION_NOT_STARTED");
    const selectedTargetId = await this.#storage.get(SELECTED_TAB_KEY);
    const targets = await this.#binding.devtools.listTargets(sessionId);
    return targets.filter(target => target.type === "page" && typeof target.url === "string").flatMap(target => {
      try {
        const url = normalizePublicUrl(target.url || "");
        assertHostAllowed(url, this.#allowedHosts);
        return [{
          id:target.id,
          title:sanitizeUntrustedText(target.title || url.hostname, 120),
          url:url.origin + url.pathname,
          active:target.id === selectedTargetId
        }];
      } catch {
        return [];
      }
    }).slice(0, 12);
  }

  async selectTab(targetId: string): Promise<BrowserObservation> {
    if (!targetId || targetId.length > 200) throw new Error("BROWSER_TAB_ID_INVALID");
    const tabs = await this.listTabs();
    if (!tabs.some(tab => tab.id === targetId)) throw new Error("BROWSER_TAB_NOT_AVAILABLE");
    await this.#storage.put(SELECTED_TAB_KEY, targetId);
    return this.observe();
  }

  async close(): Promise<void> {
    const sessionId = await this.#sessionId();
    if (!sessionId) return;
    await this.#binding.closeSession(sessionId);
    await this.#storage.put(SESSION_KEY, null);
    await this.#storage.put(SESSION_HOSTS_KEY, []);
    await this.#storage.put(SELECTED_TAB_KEY, null);
  }
}
