import type { ConceptChoice, ConceptDimension } from "./concept-catalogue";

const DIMENSION_NAMES: Record<ConceptDimension, string> = {
  situation: "Situation",
  conflictSource: "Source of conflict",
  distinctiveElement: "Distinctive element",
  stakeKind: "What is at stake",
};

/** The prompt block for rolled choices; empty when there are none. */
export function formatConceptBlock(choices: readonly ConceptChoice[]): string {
  if (choices.length === 0) return "";
  return [
    "Concept constraints for this case. Build the story around these choices, expressed in this genre's own terms. The campaign context still overrides them where it conflicts.",
    ...choices.map(
      (choice) => `- ${DIMENSION_NAMES[choice.dimension]}: ${choice.guidance}`,
    ),
  ].join("\n");
}
