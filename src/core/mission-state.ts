import type { MissionStatus } from "./contracts";

const transitions: Record<MissionStatus, ReadonlySet<MissionStatus>> = {
  queued: new Set(["running", "blocked", "cancelled"]),
  running: new Set(["waiting_owner", "completed", "verified", "failed", "blocked", "unknown", "cancelled"]),
  waiting_owner: new Set(["running", "blocked", "cancelled", "unknown"]),
  completed: new Set(),
  verified: new Set(),
  failed: new Set(["queued"]),
  blocked: new Set(["queued", "cancelled"]),
  unknown: new Set(["waiting_owner", "queued", "cancelled"]),
  cancelled: new Set()
};

export function transitionMission(current: MissionStatus, next: MissionStatus): MissionStatus {
  if (current === next) return current;
  if (!transitions[current]?.has(next)) throw new Error(`MISSION_TRANSITION_INVALID:${current}->${next}`);
  return next;
}

export function isTerminal(status: MissionStatus): boolean {
  return ["completed", "verified", "failed", "blocked", "cancelled"].includes(status);
}

export function recoveryDecision(input: { status: MissionStatus; lastAction?: "read" | "write" | "external"; actionOutcome?: "known" | "unknown" }): "resume" | "reconcile" | "stop" {
  if (input.status === "cancelled" || input.status === "verified" || input.status === "completed") return "stop";
  if (input.actionOutcome === "unknown" || input.lastAction === "external") return "reconcile";
  if (input.status === "running" || input.status === "waiting_owner" || input.status === "unknown") return "reconcile";
  return "resume";
}
