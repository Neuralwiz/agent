# Agent delivery roadmap

## Slice 1 — Chat + real browser foundation

- [x] Chat-first React shell
- [x] Owner-token boundary for the single-owner bootstrap
- [x] Conversation-scoped Durable Object
- [x] Durable, HMAC-signed digest-chained event journal
- [x] Browser progress fingerprints and repeated-action stagnation guard
- [x] Same-run receipt IDs and deterministic final-claim validation
- [x] Bounded tool-calling loop
- [x] Browser Run session and CDP adapter
- [x] Owner-derived host scope
- [x] Read-oriented network interception
- [x] Compact DOM observation and Live View handoff
- [ ] Install dependencies and run typecheck/build/tests
- [ ] Configure Cloudflare Browser Run and secrets
- [ ] Exercise a real public URL end-to-end

## Slice 2 — Reliable browsing

- [ ] Multi-tab model with explicit tab identity
- [ ] Search engine and source discovery with per-source host grants
- [ ] Better accessibility-tree snapshots and element grounding
- [ ] Navigation wait strategy based on lifecycle and stable DOM
- [ ] Screenshot evidence and visual state comparison
- [ ] Session expiry/reconnect tests
- [ ] Continuous method-level network enforcement between CDP operations (persistent connection or a verified egress design)
- [ ] Browser run lease and recovery after Durable Object restart
- [ ] Per-mission and per-day cost ceilings

## Slice 3 — Owner handoff and consequential actions

- [ ] Exact-payload approval cards
- [ ] Approval bound to owner, mission, session, URL, action, and payload digest
- [ ] One-time approval consumption
- [ ] Human takeover and explicit hand-back
- [ ] Separate policy for login and identity verification
- [ ] External actions remain disabled until a complete audit path exists

## Slice 4 — Work beyond browsing

- [ ] Read and write project files in an isolated workspace
- [ ] Preview, test, repair, and verify web projects
- [ ] GitHub and connected-service adapters
- [ ] Unified project memory and cross-turn checkpoints
- [ ] Independent acceptance evaluators for different task classes

## Release gate

A release claim must name the exact commit, actual test commands and results, Cloudflare deployment/version, and a real end-to-end task. Missing evidence is `not_run`, not pass.
