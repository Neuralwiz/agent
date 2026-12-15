import type { AgentEnv, MissionEvent, MissionStatus } from "../core/contracts";
import type { ModelMessage } from "../core/model";
import { runAgentTurn } from "../core/agent-loop";
import { createJournalEvent, verifyJournal } from "../core/journal";
import { transitionMission } from "../core/mission-state";
import { compactConversationHistory } from "../core/conversation-history";

interface SqlCursor<T> { toArray(): T[]; one(): T | undefined }
interface DurableState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
    sql: { exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursor<T> };
  };
}
interface EventRow { seq:number; id:string; kind:string; payload:string; at:string; digest:string; signature:string; previous_digest:string|null }
interface StreamEvent { id:string; seq:number; kind:string; at:string; payload:Record<string,unknown>; digest?:string; signature?:string; previousDigest?:string|null }
interface TurnBody { text:string; conversationId:string; turnId:string }

const safeCode = (error: unknown) => {
  const raw = error instanceof Error ? error.message : "AGENT_RUNTIME_FAILED";
  return /^[A-Z0-9_:.-]{3,100}$/.test(raw) ? raw : "AGENT_RUNTIME_FAILED";
};
const uuid = () => crypto.randomUUID();

export class AgentSession {
  readonly #ctx: DurableState;
  readonly #env: AgentEnv;
  #active = false;
  #abortController: AbortController | null = null;

  constructor(ctx: DurableState, env: AgentEnv) {
    this.#ctx = ctx;
    this.#env = env;
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS mission_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL,
      at TEXT NOT NULL,
      digest TEXT NOT NULL,
      signature TEXT NOT NULL,
      previous_digest TEXT
    )`);
    ctx.storage.sql.exec(`CREATE TRIGGER IF NOT EXISTS mission_events_no_update
      BEFORE UPDATE ON mission_events BEGIN SELECT RAISE(ABORT, 'MISSION_JOURNAL_APPEND_ONLY'); END`);
    ctx.storage.sql.exec(`CREATE TRIGGER IF NOT EXISTS mission_events_no_delete
      BEFORE DELETE ON mission_events BEGIN SELECT RAISE(ABORT, 'MISSION_JOURNAL_APPEND_ONLY'); END`);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/events") {
      const rawAfter = Number(url.searchParams.get("after") || 0);
      const after = Number.isSafeInteger(rawAfter) && rawAfter >= 0 ? rawAfter : 0;
      const count = this.#ctx.storage.sql.exec<{count:number}>("SELECT COUNT(*) AS count FROM mission_events").one()?.count || 0;
      if (count > 5000) return Response.json({error:"JOURNAL_REVIEW_REQUIRED"},{status:503});
      const rows = this.#ctx.storage.sql.exec<EventRow>("SELECT * FROM mission_events ORDER BY seq ASC LIMIT 5000").toArray();
      const events = rows.map(row => {
        const payload = JSON.parse(row.payload) as Record<string,unknown>;
        return { id:row.id, missionId:String(payload.missionId || "conversation"), seq:row.seq, kind:row.kind as MissionEvent["kind"], at:row.at, payload, previousDigest:row.previous_digest, digest:row.digest, signature:row.signature };
      });
      if (!await verifyJournal(events,this.#env.AGENT_JOURNAL_KEY)) return Response.json({error:"JOURNAL_INTEGRITY_FAILED"},{status:503});
      const selected = events.filter(event => event.seq > after);
      const page = after === 0 ? selected.slice(-500) : selected.slice(0,500);
      return Response.json(page, { headers: { "cache-control":"no-store" } });
    }
    if (request.method === "GET" && url.pathname === "/state") {
      const state = await this.#ctx.storage.get<Record<string, unknown>>("agent:mission-state");
      return Response.json(state || { status:"idle" }, { headers: { "cache-control":"no-store" } });
    }
    if (request.method === "POST" && url.pathname === "/cancel") {
      if (!this.#abortController || !this.#active) return Response.json({ ok:false, error:"MISSION_NOT_RUNNING" }, { status:409 });
      this.#abortController.abort();
      return Response.json({ ok:true, status:"cancellation_requested" }, { headers:{"cache-control":"no-store"} });
    }
    if (request.method === "POST" && url.pathname === "/turn") return this.#turn(request);
    return Response.json({ error:"NOT_FOUND" }, { status:404 });
  }

  async #append(kind: string, payload: Record<string, unknown>): Promise<MissionEvent> {
    const previous = this.#ctx.storage.sql.exec<EventRow>("SELECT seq,digest FROM mission_events ORDER BY seq DESC LIMIT 1").one();
    const event = await createJournalEvent({
      id:uuid(), missionId:String(payload.missionId || "conversation"), seq:(previous?.seq || 0)+1,
      kind:kind as MissionEvent["kind"], payload, previousDigest:previous?.digest || null, signingKey:this.#env.AGENT_JOURNAL_KEY
    });
    this.#ctx.storage.sql.exec(
      "INSERT INTO mission_events (id,kind,payload,at,digest,signature,previous_digest) VALUES (?,?,?,?,?,?,?)",
      event.id, event.kind, JSON.stringify(event.payload), event.at, event.digest, event.signature, event.previousDigest
    );
    return event;
  }

  #turn(request: Request): Response {
    if (this.#active) return Response.json({ error:"MISSION_ALREADY_RUNNING" }, { status:409 });
    const abortController = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start: async controller => {
        const encoder = new TextEncoder();
        const push = (event: StreamEvent) => {
          try { controller.enqueue(encoder.encode(`id: ${event.seq}\nevent: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`)); } catch { /* disconnected subscriber; journal remains durable */ }
        };
        this.#active = true;
        this.#abortController = abortController;
        const heartbeat = setInterval(() => {
          try { controller.enqueue(encoder.encode(": keepalive\n\n")); } catch { /* disconnected subscriber */ }
        }, 15_000);
        try {
          // Keep the Durable Object request alive for the entire asynchronous turn.
          // Detaching this promise lets the response stream close before the model replies.
          await this.#run(request, push, abortController.signal);
        } catch (error) {
          const code = safeCode(error);
          try {
            const event = await this.#append("mission.error", { code });
            push(event);
          } catch {
            // Even journal failures must reach the connected client as a terminal event.
            push({ id:uuid(), seq:0, kind:"mission.error", at:new Date().toISOString(), payload:{ code:"JOURNAL_WRITE_FAILED" } });
          }
        } finally {
          clearInterval(heartbeat);
          this.#active = false;
          this.#abortController = null;
          try { controller.close(); } catch { /* client disconnected */ }
        }
      }
    });
    return new Response(stream, { headers:{
      "content-type":"text/event-stream; charset=utf-8",
      "cache-control":"no-cache, no-store, no-transform",
      "x-accel-buffering":"no"
    }});
  }

  async #run(request: Request, push: (event: StreamEvent) => void, signal: AbortSignal): Promise<void> {
    const body = await request.json() as Partial<TurnBody>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : "";
    const turnId = typeof body.turnId === "string" ? body.turnId : "";
    if (!text || text.length > 12_000 || !/^[A-Za-z0-9_-]{8,100}$/.test(conversationId) || !/^[A-Za-z0-9_-]{8,100}$/.test(turnId)) {
      throw new Error("TURN_INPUT_INVALID");
    }
    const turnKey = "agent:turn:" + turnId;
    const existing = await this.#ctx.storage.get<{ status:string; firstSeq:number }>(turnKey);
    if (existing) throw new Error(existing.status === "running" ? "TURN_ALREADY_RUNNING" : "TURN_ALREADY_RECORDED");
    const missionId = uuid();
    const ownerId = "owner";
    const state = { id:missionId, conversationId, ownerId, goal:text, status:"running" as MissionStatus, revision:1, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString() };
    await this.#ctx.storage.put("agent:mission-state", state);
    const first = await this.#append("mission.started", { missionId, turnId, goal:text.slice(0,600), status:"running" });
    await this.#ctx.storage.put(turnKey, { status:"running", firstSeq:first.seq });
    push(first);
    const emit = async (kind:string, payload:Record<string,unknown>) => {
      if (kind === "assistant.delta") {
        const delta = typeof payload.delta === "string" ? payload.delta.slice(0, 4000) : "";
        if (delta) push({ id:uuid(), seq:0, kind, at:new Date().toISOString(), payload:{ delta, missionId, turnId } });
        return;
      }
      if (kind === "browser.liveview") {
        // Live View URLs are bearer credentials: stream them once, never persist them.
        push({ id:uuid(), seq:0, kind, at:new Date().toISOString(), payload:{ ...payload, missionId, turnId } });
        await this.#append("browser.state", { phase:"live-view-issued", liveViewAvailable:true, missionId, turnId });
        return;
      }
      const event = await this.#append(kind, { ...payload, missionId, turnId });
      push(event);
    };
    const history = compactConversationHistory(await this.#ctx.storage.get<ModelMessage[]>("agent:history") || []);
    try {
      const result = await runAgentTurn({
        ownerText:text, history, modelGateway:this.#env.MODEL_GATEWAY,
        model:this.#env.XAI_MODEL || this.#env.AGENT_MODEL || "grok-4.1",
        browserBinding:this.#env.BROWSER, storage:this.#ctx.storage, emit, signal,
        maxTurns:Math.min(12,Math.max(1,Number(this.#env.AGENT_MAX_TURNS)||8)),
        maxActions:Math.min(24,Math.max(1,Number(this.#env.AGENT_MAX_ACTIONS)||18))
      });
      const nextHistory = compactConversationHistory(result.messages);
      await this.#ctx.storage.put("agent:history", nextHistory);
      const status: MissionStatus = result.status === "waiting_owner" ? "waiting_owner" : result.status === "unknown" ? "unknown" : "completed";
      const nextStatus = transitionMission(state.status, status);
      await this.#ctx.storage.put("agent:mission-state", { ...state, status:nextStatus, updatedAt:new Date().toISOString() });
      await emit("assistant.message", { text:result.answer, status });
      await emit("mission.finished", { status, verified:false, note:status === "completed" ? "Conversation turn finished; goal verification is separate." : "Execution is not verified." });
      await this.#ctx.storage.put(turnKey, { status:"done", firstSeq:first.seq });
    } catch (error) {
      const code = safeCode(error);
      if (signal.aborted || code === "AGENT_ABORTED") {
        const nextStatus = transitionMission(state.status, "cancelled");
        await this.#ctx.storage.put("agent:mission-state", { ...state, status:nextStatus, updatedAt:new Date().toISOString() });
        await emit("mission.finished", { status:"cancelled", verified:false, note:"The owner stopped this mission." });
        await this.#ctx.storage.put(turnKey, { status:"cancelled", firstSeq:first.seq });
        return;
      }
      const status: MissionStatus = code.includes("UNKNOWN") ? "unknown" : "failed";
      const nextStatus = transitionMission(state.status, status);
      await this.#ctx.storage.put("agent:mission-state", { ...state, status:nextStatus, updatedAt:new Date().toISOString() });
      await emit("mission.error", { code, status });
      await this.#ctx.storage.put(turnKey, { status:"failed", firstSeq:first.seq });
    }
  }
}
