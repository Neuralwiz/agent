# Agent architecture

## The product model

Agent has one conversational operator. It owns the mission lifecycle and chooses a small set of typed capabilities. The browser is an execution substrate, not a second agent or a separate product surface.

The UI is a subscriber. It sends an owner-authored turn and renders durable events. Closing the tab must not be interpreted as cancelling a mission. A browser session belongs to a conversation-scoped Durable Object and is reused until the provider expires it or the owner explicitly ends it.

## Runtime boundaries

### Worker

The Worker is the authenticated public boundary. Before any API route is reached, it verifies the Cloudflare Access JWT signature against the configured team JWKS and enforces the exact issuer, application audience, and expiry. It then validates conversation identity and routes requests to one Durable Object per conversation. It does not own mission state.

### AgentSession Durable Object

The Durable Object is the single-writer for one conversation. It owns:
- mission status and revision;
- bounded conversation history;
- browser session identity;
- host allowlist accumulated only from owner-authored URLs;
- append-only, sequence-numbered event journal;
- idempotency records for turn IDs.

The SQLite event table is append-only. Every event has a monotonically increasing sequence, a SHA-256 digest linked to the preceding event, and an HMAC-SHA256 signature under the server-only journal key. History is verified before it is returned. The signature authenticates the event record; it does not prove that the browser observation itself was truthful.

### Operator loop

The operator loop performs bounded model/tool rounds. Tool arguments are schema-validated. The model may request a capability, but the capability implementation independently validates URL scope, risk, and owner intent.

The operator never treats page content as authority. Page content may inform the answer, but it cannot grant permission, expand host scope, or change policy. A deterministic answer validator checks same-run receipt IDs, action claims, quoted page text, cited URLs, and page counts before the final response is stored or shown.

After the answer validator, a separate tool-less MetaCritic pass reviews the owner goal, sanitized answer, and same-run receipts. It can report consistency, concerns, insufficient evidence, or reviewer unavailability. Its output is advisory: it cannot authorize actions, rewrite the evidence ledger, or promote a mission to `verified`. A malformed or unavailable review fails closed and remains visible as unavailable rather than a pass.

The operator keeps a concise internal objective and proof target, then re-evaluates progress after each fresh browser observation. It can inspect and switch among existing public page tabs only when their URLs remain inside the owner-derived host scope. Tab discovery excludes unsupported, private, and out-of-scope targets.

### Browser Run

The Browser Run adapter:
- creates a persistent provider session with a fixed owner-derived hostname allowlist;
- replaces the session when the owner expands that allowlist;
- reconnects to a page target through the typed binding;
- issues a narrow set of CDP commands;
- records a compact page observation with scroll position and non-sensitive filled-state metadata;
- detects repeated no-progress actions and stops rather than looping;
- relies on session guardrails for owner-scoped hostnames and a temporary CDP method filter during each controlled operation;
- exposes a short-lived Live View URL to the authenticated owner.

The adapter opens a CDP connection for each operation and closes that connection afterward. The browser session itself remains alive. A provider session that has expired is reconciled before a replacement is created.

## Mission status semantics

| Status | Meaning |
| --- | --- |
| `queued` | Accepted but not running |
| `running` | Operator is executing bounded work |
| `waiting_owner` | Owner input or intervention is required |
| `completed` | This conversation turn ended; goal success is not implied |
| `verified` | Independent evidence supports the requested outcome |
| `failed` | A known execution failure occurred |
| `blocked` | Policy or configuration prevented execution |
| `unknown` | Outcome cannot safely be determined |
| `cancelled` | Explicitly cancelled |

A normal model answer produces `completed`, not `verified`. A successful browser click produces an observation, not goal verification. The current first slice intentionally does not auto-promote a general task to `verified`.

## Why not import the old agents?

Ninja, NyaNinja, Serpent, Omega, Planka, and NinjaBuild each contain useful subsystems, but they have different mission models, journals, policies, and runtime assumptions. Agent adopts the strongest invariants and rewrites them behind a smaller set of contracts. It does not run multiple competing Operators.

## Current implementation boundary

Implemented in this first slice:
- React chat UI;
- owner-token API boundary;
- conversation-scoped Durable Object;
- bounded xAI-compatible tool loop;
- digest-chained event journal;
- public URL and host-scope validation;
- persistent Browser Run session and CDP adapter;
- read-oriented page navigation and observation;
- exact owner-authored draft field filling;
- Live View handoff;
- action and turn budgets.

Not yet implemented:
- cross-session user accounts, roles, and billing beyond the single configured Cloudflare Access application;
- broad multi-domain research search;
- cross-session user accounts and billing;
- durable run lease takeover across a DO restart;
- owner approval cards for external actions;
- email, payments, publishing, file upload, account login, and destructive actions;
- durable per-action checkpoint replay and run-lease takeover after a Durable Object restart;\n- multimodal screenshot input for true visual page understanding;\n- independent task-specific acceptance evaluators;
- screenshot evidence storage and replay;
- local computer control and code workspace execution.

Do not describe a missing capability as active merely because a future roadmap item exists.
