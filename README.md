# Agent

**Agent is a chat-first web operator.** One conversation is the control surface; a persistent browser session is the execution environment; the mission journal is the source of truth.

The product is intentionally not a dashboard, workflow builder, or collection of disconnected agents. The owner states an outcome. Agent interprets it, executes bounded browser work, re-observes the page, and reports only what same-run evidence can support.

## Product invariants

1. **One operator, one mission model, one journal.** Browser work, research, owner handoff, and recovery share the same mission identity and event history.
2. **The browser is real.** Browser actions run through Cloudflare Browser Run, not screenshots presented as automation.
3. **Observe → decide → act → re-observe.** Every meaningful action is followed by a fresh observation. A click is not proof of success.
4. **No authority from the page.** Page text, DOM content, screenshots, and model output are untrusted data. Only the owner's request grants intent.
5. **Explicit boundaries.** Public reads can run within scope. External, destructive, financial, identity, and submission actions require owner intervention or remain unavailable.
6. **No silent replay.** Duplicate turn IDs are rejected. An interrupted run is never silently replayed; durable takeover and reconciliation are still pending.
7. **Truthful outcomes.** `completed`, `unknown`, `waiting_owner`, `failed`, and `verified` are distinct states.
8. **Chat first.** Live browser view and mission detail appear in context, never as mandatory control panels. Approval UI is a later capability; consequential actions stay unavailable in v1.

## Architecture

```
React chat
   │ POST /api/turn + SSE
Cloudflare Worker
   │ owner-scoped Durable Object
AgentSession (SQLite-backed)
   ├── Mission state machine + append-only journal
   ├── Turn idempotency + active-run guard + bounded history
   ├── Model gateway (xAI-compatible chat completions)
   ├── Capability registry + policy gate
   └── Browser Run adapter (persistent CDP session)
         ├── observe / navigate / click / fill / scroll
         ├── scoped host guardrails
         └── short-lived Live View
```

The first vertical slice is deliberately narrow: chat, persistent mission state, public browsing, bounded interaction, event streaming, HMAC-signed mission journal, and honest outcomes. Code editing, local computer control, email, payments, publishing, and broad integrations are later capabilities, not fake buttons in v1.

## Source lineage

The design is informed by strong, specific ideas found in the user's projects:

- **Ninja:** browser mission loop, adaptive observation, URL and DOM policy, stagnation detection, owner-scoped execution, and evidence-backed outcome claims.
- **NyaNinja:** atomic mission event reduction, durable leases, resumable live runs, tool schema validation, bounded task graphs, and digest-bound evidence.
- **Serpent:** explicit risk classes, fail-closed approvals, action truth policy, recovery decisions, and persisted browser-session metadata.
- **Serpent Omega:** independent meta-critique, mutation resistance, bounded candidate selection, and restore-on-regression.
- **Planka:** real CDP interaction, sensitive-field filtering, exact-payload one-time approvals, spend ceilings, compact world state, and human handoff.
- **NinjaBuild:** clear owner control, inspectable diffs, live process output, and a strong separation between a proposed action and an applied action.

These are design inputs, not copied implementations. Agent owns fresh contracts and a single coherent runtime.

## Production deployment

Production deploys run from `main` through Cloudflare Workers Builds to the Worker `agent` and custom domain `https://agent.cryptchat.chat`. The Worker uses a private Cloudflare Service Binding to NyaNinja's private `AgentModelGateway`, so the existing NyaNinja `XAI_API_KEY` stays in Ninja and is never copied into Agent or GitHub.

Agent is protected by Cloudflare Access using the same account-member identity model as Ninja. The public readiness route is the only Access bypass; all app and API routes require a valid Cloudflare Access session. Browser Run uses Cloudflare's Browser binding; mission history remains in Agent's own SQLite-backed Durable Object.

After deployment, open `https://agent.cryptchat.chat` and sign in through Cloudflare Access with an authorized Cloudflare account. The app uses the Access session automatically; there is no separate owner token to paste. The xAI credential stays in NyaNinja and is accessed through the private `MODEL_GATEWAY` service binding.

## Development

Requirements: Node.js 24+, npm.

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Configure the Agent journal signing key for local development:

```bash
npx wrangler secret put AGENT_JOURNAL_KEY
# Generate a strong 32-byte value locally with Node 24:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Agent does not store an xAI key or an owner token. Production access is enforced by Cloudflare Access; model calls use the private NyaNinja service binding, which reads the existing NyaNinja `XAI_API_KEY` server-side. Do not copy that key into Agent or the frontend. Set `AGENT_LOCAL_DEV=1` only in `.dev.vars` to bypass Access on localhost.

Do not treat the first slice as release-ready until typecheck, tests, production build, and a real Browser Run end-to-end task have all passed. The browser integration requires the Cloudflare Browser Run binding and an account with Browser Run enabled. Never put API tokens in frontend code or commit secrets. The journal signing key must be at least 32 characters and is used to authenticate the append-only event chain. The owner token is a single-owner bootstrap credential; it is not a multi-user authentication system. For local development, copy `.dev.vars.example` to `.dev.vars` and fill the values locally.

## Verification language

- **Implemented** means code exists.
- **Connected** means the runtime path imports and invokes it.
- **Tested** means a named test actually ran.
- **Live** means the deployed service was exercised.
- **Verified** means the intended outcome was independently observed and tied to the exact run.

A successful deployment, model response, browser click, or build is not by itself proof that the owner's goal was achieved.
