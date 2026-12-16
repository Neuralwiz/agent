# Delegated web execution under a NyaNinja Mission

Status: architecture contract / implementation not yet connected.

Agent is the specialist web operator. When invoked by NyaNinja, it must act as a delegated execution runtime for an existing parent Mission, not create a competing user-level Mission.

## Ownership

- NyaNinja owns the parent objective, Mission ID, project, compiled plan, task graph, policy, permits, budget, approvals, cross-tool journal, evidence index, progress, and final verification.
- Agent owns Browser Run sessions, CDP interaction, page observation, allowed-host enforcement, tab handling, live view, and browser-specific operational diagnostics.
- Agent's existing standalone chat mode remains available. In standalone mode Agent may continue to create its own Mission as it does today.
- In delegated mode, all emitted events and receipts carry the supplied parent `missionId`, `projectId`, `taskId`, and `planDigest`. Agent must not mint a new parent Mission ID.

## Delegated mode requirements

The internal endpoint must accept only a versioned, authenticated delegation envelope from a private NyaNinja service binding. The envelope is bound to:
- parent Mission and project IDs;
- compiled task ID and plan digest;
- idempotency key;
- owner-authorized goal and allowed host set;
- explicit allowlisted browser actions;
- maximum action count and wall-clock duration;
- expiry and signature.

Agent must validate the envelope before acquiring or reusing a browser session. The model and page content cannot widen any of these fields. A duplicate idempotency key must return the original task state/receipt or a reconciliation result; it must not silently launch another browser run.

## Browser operation contract

The first delegated capability is intentionally read-focused:
- open an explicitly authorized public HTTPS URL within the signed host scope;
- observe current page;
- click an exact visible read-only navigation control;
- scroll and navigate back;
- list and select tabs within the delegated session.

Form submission, login, payments, purchases, sends, publishing, destructive operations, legal acceptance, and identity checks remain unavailable in this initial integration. Existing standalone safety constraints remain in force.

Every action must be followed by a fresh observation. Return sanitized observations, action records, exact source URLs, timestamps, and a digest-linked event head. Never return secrets, sensitive fields, or long-lived browser credentials. Live-view URLs are bearer credentials and must be delivered transiently, not persisted in the journal.

## Receipt and lifecycle

A delegated receipt must include the exact parent IDs, plan digest, task ID, Agent run ID, terminal status, observation/action references, Agent journal head digest, and canonical receipt digest.

Terminal statuses remain distinct: `completed`, `waiting_owner`, `blocked`, `failed`, and `unknown`. `completed` means only that the bounded browser task finished; it is not proof that the parent Mission's objective was achieved. NyaNinja independently verifies the result before dependent tasks can proceed.

Agent may keep its own append-only operational journal, but the parent Mission's authoritative event and evidence history lives in NyaNinja. The adapter must verify the Agent trace and append a linked receipt to the parent journal.

## Avoiding orchestration loops

In delegated mode Agent must not:
- create a new parent Mission;
- independently re-plan the user's overall objective;
- choose tools outside the signed capability;
- broaden the host allowlist or action budget;
- call back into NyaNinja to start another Mission;
- report a browser action as success without a fresh observation.

Agent can still use its standalone model gateway for standalone conversations. The delegated browser executor should not need a model call to NyaNinja and should not receive or store the xAI API key.

## Current status

The current Agent implementation is a standalone chat-first web operator with a per-turn Mission ID, a SQLite-backed append-only journal, a Browser Run client, and an Agent → NyaNinja model-gateway service binding. It does not yet expose the authenticated delegated-execution endpoint or the NyaNinja → Agent service binding. Do not describe the systems as integrated until a real same-Mission Browser Run test and production deployment pass.
