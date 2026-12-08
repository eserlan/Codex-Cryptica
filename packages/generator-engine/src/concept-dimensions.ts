/**
 * Public API for creative concept dimensions. The catalogue, eligibility,
 * selection, scenario preferences and prompt formatting live in sibling modules.
 */

export {
  CONCEPT_DIMENSIONS,
  type GenreFamily,
  type ConceptDimension,
  type ConceptEntry,
  type ConceptChoice,
} from "./concept-catalogue";
export { conceptPool, genreFamily } from "./concept-pool";
export {
  rollConcept,
  rollBiasedConcept,
  type BiasedConceptOptions,
} from "./concept-selection";
export {
  ADVENTURE_EMPHASIS_SITUATIONS,
  ADVENTURE_EMPHASIS_CONFLICTS,
  rollAdventureConcept,
} from "./concept-adventure";
export { rollMysteryConcept } from "./concept-mystery";
export {
  HEIST_SITUATIONS,
  HEIST_CONFLICTS,
  rollHeistConcept,
} from "./concept-heist";
export {
  COUNCIL_VOTE_SITUATIONS,
  COUNCIL_VOTE_CONFLICTS,
  rollCouncilVoteConcept,
} from "./concept-council-vote";
export { formatConceptBlock } from "./concept-format";
