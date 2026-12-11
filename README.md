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

Production deploys run directly from `main` to the Cloudflare Worker `agent` and the custom domain `https://agent.cryptchat.chat`. The repository workflow runs `npm ci`, `npm run build`, then Wrangler deploys the Worker, static assets, Browser binding, and SQLite-backed Durable Object migration.

Add these GitHub Actions repository secrets before the first deployment:

- `CLOUDFLARE_API_TOKEN` — Cloudflare API token with permission to deploy Workers and configure the Worker's bindings.
- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID for `cryptchat.chat`.
- `XAI_API_KEY` — server-side xAI API key.
- `AGENT_OWNER_TOKEN` — a private random token of at least 32 characters. Use it in Agent's Operator access settings after deployment.
- `AGENT_JOURNAL_KEY` — a separate private signing key of at least 32 characters.

The workflow writes the three runtime values as Worker secrets during each deploy. Never expose them in Vite variables or commit them. After the first successful deploy, verify `/api/health`, then verify a real authenticated Browser Run before calling the product fully operational.

## Development

Requirements: Node.js 24+, npm.

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Configure server-side secrets before enabling model-backed turns:

```bash
npx wrangler secret put XAI_API_KEY
npx wrangler secret put AGENT_OWNER_TOKEN
npx wrangler secret put AGENT_JOURNAL_KEY
# Generate a strong 32-byte value locally with Node 24:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
# Optional override if the model name differs in your xAI account:
npx wrangler secret put XAI_MODEL
```

Do not treat the first slice as release-ready until typecheck, tests, production build, and a real Browser Run end-to-end task have all passed. The browser integration requires the Cloudflare Browser Run binding and an account with Browser Run enabled. Never put API tokens in frontend code or commit secrets. The journal signing key must be at least 32 characters and is used to authenticate the append-only event chain. The owner token is a single-owner bootstrap credential; it is not a multi-user authentication system. For local development, copy `.dev.vars.example` to `.dev.vars` and fill the values locally.

## Verification language

- **Implemented** means code exists.
- **Connected** means the runtime path imports and invokes it.
- **Tested** means a named test actually ran.
- **Live** means the deployed service was exercised.
- **Verified** means the intended outcome was independently observed and tied to the exact run.

A successful deployment, model response, browser click, or build is not by itself proof that the owner's goal was achieved.
