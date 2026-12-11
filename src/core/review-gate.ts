import type { ReviewVerdict } from "./meta-critic";

export function applyReviewGate(input: {
  status: string;
  answer: string;
  requiresEvidence: boolean;
  verdict: ReviewVerdict;
}): { status: string; answer: string } {
  if (input.status !== "completed" || !input.requiresEvidence || input.verdict === "consistent") {
    return { status: input.status, answer: input.answer };
  }
  const note = input.verdict === "unavailable"
    ? "Jag kunde inte genomföra den oberoende kontrollen. Resultatet är därför inte verifierat."
    : "Den oberoende kontrollen hittade otillräckligt eller motstridigt underlag. Resultatet är därför inte verifierat.";
  return { status: "unknown", answer: input.answer + "\n\n" + note };
}
