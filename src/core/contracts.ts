export type MissionStatus = "queued" | "running" | "waiting_owner" | "completed" | "verified" | "failed" | "blocked" | "unknown" | "cancelled";
export type RiskClass = "read" | "write" | "external" | "destructive" | "identity";
export type EvidenceStatus = "passed" | "failed" | "not_run" | "unknown" | "needs_human";
export type EventKind = "mission.started" | "assistant.delta" | "assistant.message" | "activity" | "browser.state" | "browser.liveview" | "approval.required" | "evidence.recorded" | "mission.finished" | "mission.error" | "mission.review";

export interface Mission {
  id: string;
  conversationId: string;
  ownerId: string;
  goal: string;
  status: MissionStatus;
  createdAt: string;
  updatedAt: string;
  revision: number;
  browserSessionId?: string;
  allowedHosts: string[];
}

export interface MissionEvent<T = Record<string, unknown>> {
  id: string;
  missionId: string;
  seq: number;
  kind: EventKind;
  at: string;
  payload: T;
  previousDigest: string | null;
  digest: string;
  signature: string;
}

export interface Evidence {
  id: string;
  missionId: string;
  kind: "browser" | "observation" | "approval" | "model" | "test";
  status: EvidenceStatus;
  summary: string;
  sourceDigest?: string;
  artifactDigest?: string;
  references: Array<{ kind: string; id: string; digest?: string }>;
  at: string;
}

export interface BrowserObservation {
  url: string;
  title: string;
  text: string;
  controls: Array<{ role: "button" | "link" | "field" | "selection"; name: string; enabled: boolean; visible: boolean; filled?: boolean }>;
  scrollY: number;
  scrollHeight: number;
  observedAt: string;
}

export interface FetcherLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface AgentEnv {
  SESSIONS: DurableObjectNamespace;
  MODEL_GATEWAY: { health(): Promise<{ ok: boolean }>; completeTurn(input: { model: string; messages: import('./model').ModelMessage[]; tools: import('./model').ModelTool[] }): Promise<{ message: import('./model').ModelMessage; finishReason: string }>; streamTurn(input: { model: string; messages: import\('.\/model'\)\.ModelMessage\[\]; tools: import\('.\/model'\)\.ModelTool\[\] }): Promise<Response> };
  BROWSER: BrowserRunBinding;
  ASSETS: FetcherLike;
  XAI_MODEL?: string;
  AGENT_MODEL?: string;
  AGENT_MAX_TURNS?: string;
  AGENT_MAX_ACTIONS?: string;
  AGENT_JOURNAL_KEY: string;
  AGENT_LOCAL_DEV?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
}

export interface BrowserRunBinding {
  acquire(options?: Record<string, unknown>): Promise<{ sessionId: string; targets?: Array<{ id: string; type: string; url?: string }> }>;
  getSession(sessionId: string): Promise<unknown | null>;
  connectSession(sessionId: string, options?: Record<string, unknown>): Promise<{ webSocket: FetcherLike }>;
  closeSession(sessionId: string): Promise<unknown>;
  getLiveView(sessionId: string, options?: Record<string, unknown>): Promise<{ devtoolsFrontendUrl: string }>;
  devtools: { listTargets(sessionId: string, options?: Record<string, unknown>): Promise<Array<{ id: string; type: string; url?: string; title?: string; devtoolsFrontendUrl?: string }>> };
}

export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): { fetch(request: Request): Promise<Response> };
}
export interface DurableObjectId {}
