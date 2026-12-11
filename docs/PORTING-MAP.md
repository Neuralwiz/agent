# Porting map from Neuralwiz projects

This document records what was inspected, what was carried into Agent, and what is deliberately deferred. The target is a new, coherent operator—not a merge of six runtime stacks.

| Source | Strong existing capability | Agent treatment |
| --- | --- | --- |
| Ninja | Browser mission loop with objective progress, stagnation detection, adaptive target checks, same-session Browser Run, and public-domain restrictions | Rebuilt as a smaller CDP adapter with owner-derived host grants, request interception, page fingerprints, repeat-action blocking, and Live View |
| NyaNinja | Mission event reducer, Durable Object mission store, idempotency, durable run concepts, progress ledger, and signed evidence ledger | Rebuilt as one conversation-scoped SQLite Durable Object, bounded tool loop, append-only sequence journal, HMAC-signed event chain, and same-run receipt IDs |
| Serpent | One risk/approval policy, shared budget concepts, and deterministic final answer validation against execution receipts | Rebuilt as typed capability policies and a deterministic truth gate for actions, receipt references, quotations, URLs, and page counts. Daily cost accounting and external approvals remain deferred |
| Serpent Omega | Independent MetaCritic, child-process environment allowlist, command guard, and restore-on-regression ideas | The independent, tool-less MetaCritic now reviews each browser mission outcome against same-run receipts. Diff/test regression review, command guards, and restore-on-regression remain reserved for the isolated code-workspace engine; MetaCritic is not a browser permission system |
| Planka | Detailed CDP interaction, sensitive-field filtering, exact owner intent, page classification, recovery from 404/login/captcha/rate-limit, and compact Swedish progress | Rebuilt first as exact-label browser actions, sensitive control filtering, no-submit policy, scoped network access, and human Live View handoff. Rich recovery classifiers and source-quality evaluation remain next |
| NinjaBuild | Deterministic plans, file-system jail, proposal digests, exact diffs, owner approval, bounded process execution, and mission continuity | Deferred until Agent gains a project/code workspace. These are the required foundation before any file-writing or terminal capability is exposed |

## Architectural decisions

### One operator instead of an agent swarm

Specialist behavior is represented as capabilities behind one registry. The same mission identity, conversation history, event journal, and policy apply to every capability. This avoids separate agents disagreeing about permissions or inventing parallel status.

### The model proposes; code authorizes

A tool call is a proposal. Each capability validates its own arguments, host scope, action risk, and owner intent. A successful model response is not a receipt.

### Browser evidence is not goal verification

A page observation proves only that a snapshot was captured. A click receipt proves only that the click command returned and a fresh observation followed. Neither proves a purchase, submission, deployment, or the user's larger goal. The current mission status therefore ends at `completed` unless a future task-specific evaluator can independently prove the requested outcome. A separate MetaCritic now checks whether the final claims are consistent with receipts and reports concerns or insufficient evidence, but it is advisory and cannot promote the mission to `verified`.

### Code editing is a separate capability family

NinjaBuild's path jail, proposal digest, diff review, and child process restrictions should be ported before Agent can edit project files or run commands. Browser safety does not imply filesystem or terminal safety.

## Inspected source areas

- Ninja: `src/browser-mission-loop.mjs`, `src/browser-interact.mjs`, `src/browser-action-policy.mjs`
- NyaNinja: `src/core/agent-loop.mjs`, `src/core/durable-object-mission-store.mjs`, `src/core/evidence-ledger.mjs`
- Serpent: `src/core/approval-policy.mjs`, `src/core/truth-policy.mjs`
- Serpent Omega: `reality/runner.mjs`, `reality/meta.mjs`, `guard/cheat-guard.mjs`
- Planka: `src/webagent/handlingar.ts`, `src/webagent/aterhamtning.ts`, `src/webagent/regler.ts`, `src/claims.ts`
- NinjaBuild: `NINJA-BUILD/local-runtime/src/agent.mjs`, `planner.mjs`, `edits.mjs`, `jail.mjs`, `meta-critic.mjs`, `mission-continuity.mjs`
