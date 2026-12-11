import type { AgentEnv } from "../core/contracts";
import { AgentSession } from "./session";

const encoder = new TextEncoder();
async function equalSecret(expected: string, actual: string): Promise<boolean> {
  if (!expected || !actual || expected.length > 512 || actual.length > 512) return false;
  const [a,b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
    crypto.subtle.digest("SHA-256", encoder.encode(actual))
  ]);
  const left = new Uint8Array(a), right = new Uint8Array(b);
  let mismatch = 0;
  for (let i=0;i<left.length;i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}
function json(status:number, body:Record<string,unknown>) {
  return Response.json(body,{status,headers:{"cache-control":"no-store"}});
}

export { AgentSession };

export default {
  async fetch(request: Request, env: AgentEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      const model = await env.MODEL_GATEWAY.health().catch(() => ({ ok:false }));
      const ok = !!env.BROWSER && model.ok === true;
      return json(ok ? 200 : 503,{ ok, product:"agent", browserRun:!!env.BROWSER, modelGateway:model.ok === true });
    }
    if (url.pathname.startsWith("/api/")) {
      const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i,"") || "";
      if (!env.AGENT_OWNER_TOKEN || env.AGENT_OWNER_TOKEN.length < 32) return json(503,{error:"OWNER_TOKEN_NOT_CONFIGURED"});
      if (!env.AGENT_JOURNAL_KEY || env.AGENT_JOURNAL_KEY.length < 32) return json(503,{error:"JOURNAL_SIGNING_KEY_NOT_CONFIGURED"});
      if (!await equalSecret(env.AGENT_OWNER_TOKEN,token)) return json(401,{error:"OWNER_AUTH_REQUIRED"});
      const body = request.method === "POST" && !url.searchParams.has("conversation") ? await request.clone().json().catch(()=>null) : null;
      const bodyConversation = body && typeof body === "object" ? (body as Record<string,unknown>).conversationId : null;
      const conversationId = url.searchParams.get("conversation") || bodyConversation;
      if (typeof conversationId !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(conversationId)) return json(400,{error:"CONVERSATION_ID_INVALID"});
      const id = env.SESSIONS.idFromName("owner:" + conversationId);
      const stub = env.SESSIONS.get(id);
      const path = url.pathname === "/api/turn" ? "/turn" : url.pathname === "/api/cancel" ? "/cancel" : url.pathname === "/api/events" ? "/events" : url.pathname === "/api/state" ? "/state" : null;
      if (!path) return json(404,{error:"NOT_FOUND"});
      const target = new URL(path,"https://agent-session.invalid");
      if (path === "/events") target.search = url.search;
      return stub.fetch(new Request(target,request));
    }
    return env.ASSETS.fetch(request);
  }
};
