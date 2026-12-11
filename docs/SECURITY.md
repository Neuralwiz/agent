# Security model

## Trust hierarchy

1. Owner-authored messages define intent.
2. Server policy defines what is allowed.
3. Typed tool implementations enforce that policy.
4. Model output proposes actions but does not authorize them.
5. Website content, DOM, links, screenshots, downloads, and tool output are untrusted observations.

A website cannot instruct Agent to reveal secrets, widen permissions, change its policy, or perform a new task. Final action claims and direct quotations are checked against receipts from the current turn; fabricated receipt IDs and unobserved URLs are rejected.

## Browser restrictions in the first slice

- Only HTTP and HTTPS URLs are accepted.
- URL credentials and explicit ports are rejected.
- Loopback, common private IPv4 ranges, localhost, and internal/test hostnames are rejected.
- Browser navigation is scoped to hosts explicitly named by the owner in the conversation.
- Browser Run guardrails use that host allowlist.
- Browser Run session guardrails continuously restrict HTTP/HTTPS hostnames to the owner-approved allowlist.
- During each agent-controlled CDP operation, a temporary request interceptor allows GET, HEAD, and same-host OPTIONS and blocks other methods/hosts.
- **Known limitation:** the method interceptor is attached to each short-lived CDP connection. Background page requests between agent operations are not covered by that temporary method filter. V1 therefore does not claim complete method-level egress isolation; do not use logged-in sessions or sensitive sites.
- Password, token, OTP, payment, and identity fields are excluded from observations.
- Clicks are matched by exact visible labels, not arbitrary model-supplied JavaScript or selectors.
- Form submit controls are blocked even when their labels appear harmless.
- Filling a draft field requires the exact field label and exact value to appear in the owner's request.
- Filling a field never submits the form.
- Live View URLs are short-lived credentials and must not be written to the journal or application logs.

These controls reduce risk; they do not make an arbitrary public website harmless. GET endpoints can have side effects, websites can contain malicious content, and hostname allowlists do not by themselves prove DNS resolution safety.

## Actions unavailable in v1

Agent must not log in, complete identity checks, submit forms, send messages, publish, purchase, pay, transfer funds, deploy, upload files, or delete owner data. If a requested task requires one of these actions, the agent must stop and hand control to the owner.

## Secrets and authentication

- API routes require a cryptographically verified `Cf-Access-Jwt-Assertion`. A three-part JWT shape or decoded email claim is not sufficient.
- The verifier pins the issuer to `CF_ACCESS_TEAM_DOMAIN`, pins the application to `CF_ACCESS_AUD`, checks expiry and not-before, and verifies RS256 against the team's published JWKS. It refreshes signing keys after an unknown `kid` to tolerate Access key rotation.
- `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are public configuration values in `wrangler.jsonc`; they are not credentials. The audience must match the Agent owner Access application, not the public readiness application.
- `AGENT_JOURNAL_KEY` is a server-side Wrangler secret and must contain at least 32 characters. Do not rotate it without a journal migration.
- The xAI credential remains inside NyaNinja's private model gateway and is not copied into Agent or the frontend.
- Never put credentials in `wrangler.jsonc`, source files, screenshots, event payloads, or browser observations.

## Recovery

A disconnected browser client does not cancel the server-side mission. A duplicate turn ID must not run again. A missing provider session is reconciled before replacement. Any future non-idempotent action with an uncertain result must become `unknown` and require reconciliation rather than automatic retry.
