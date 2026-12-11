# Agent product experience

## Promise

**Tell it what to do. Watch it get done.**

Agent is a web operator presented as a conversation. It is not a dashboard, workflow canvas, browser toolbar, or collection of specialist agents.

## Interaction rules

- The conversation is the primary surface.
- The composer is always available.
- Agent activity is short, factual, and tied to real events.
- The browser is revealed only when it adds value.
- Live View is an optional owner handoff, not a mandatory workspace.
- The user can interrupt or take over without losing the conversation context.
- A completed turn is not represented as a verified outcome unless a separate evaluator supports that claim.
- Ask one useful clarification only when the agent cannot safely proceed.

## Visual direction

- Quiet dark surfaces, high contrast typography, restrained lime accent.
- No permanent sidebar or status dashboard.
- Desktop: full-bleed browser stage with a compact floating conversation panel; the panel never takes a permanent grid column.
- Mobile: browser-first viewport with a bottom-sheet conversation, safe-area-aware controls, and a compact two-action browser rail.
- Browser chrome must expose only working controls; never present a fake refresh, history, or tab action.
- No duplicate progress indicators.
- One compact activity stream beneath the active assistant turn.
- Live browser access occupies the browser stage only while a real session is available; its handoff control remains contextual.
- The empty state is a quiet start surface, not a dashboard: one clear address/search field and a small number of useful prompts.
- Keep one primary accent, restrained borders, readable body text, and motion that respects reduced-motion preferences.
- Approval requests, when implemented, must describe the exact action and exact payload.

## First use case

The first demonstration should be:

1. Owner provides a public website URL and asks Agent to inspect it.
2. Agent opens the real Browser Run session.
3. Agent observes page content and visible controls.
4. Agent follows read-only navigation within the owner's host scope.
5. Agent summarizes findings with clear boundaries.
6. Owner can open Live View and take over the same session.

The first slice is not yet a general autonomous internet researcher. It deliberately starts with owner-scoped public browsing.

## Live browser context

When a real Browser Run observation exists, the conversation can reveal a compact page-context surface with the observed title, normalized URL, a short sanitized text excerpt, and a few visible controls. It is contextual rather than a permanent browser dashboard. If the provider issues a Live View URL, the owner can explicitly open that same session in a separate tab and take over. Live View URLs are short-lived bearer credentials: they are held only in client memory and are never written to the mission journal or browser history.

The activity stream reflects durable execution events, not invented animation. The current model gateway returns completed model turns, so the interface must not imply token-by-token assistant streaming until the gateway actually supports it.
