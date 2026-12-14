/**
 * Demand-ranked curation for operator tools: the backlog builder and the
 * parser for the anonymous demand export it reads. Kept off the package root
 * so the play-time bundle does not carry it.
 */
export {
  buildArtworkBacklog,
  parseCurationReviews,
  type ArtworkBacklogReport,
  type CurationMatcherExclusion,
} from "./curation-backlog";
export {
  CURATION_REVIEW_STATES,
  type ArtProposal,
  type CurationReviewState,
} from "./curation-proposals";
export { curationIdentity, type CurationIdentity } from "./curation-identity";
export { parseDemandReplayExport, replayArtworkDemand } from "./demand-replay";
export { readyArtworkCatalogue } from "./demand-telemetry";
export {
  DEFAULT_DEFICIENCY_FACTORS,
  DEFAULT_DEMAND_WEIGHTS,
  DEMAND_WEIGHT_RATIONALE,
  MAX_DEMAND_WEIGHT,
  type DemandOpportunity,
  type DemandWeights,
  type DeficiencyFactors,
  type UnmetQuality,
} from "./demand-priority";
export {
  DEMAND_DIAGNOSTICS,
  prepareArtworkDemand,
  rankPreparedDemand,
  type DemandMatcherBreakdown,
  type DemandOrigin,
  type DemandPriorityFilters,
} from "./demand-priority-rows";
export {
  PORTRAIT_AGES,
  PORTRAIT_CAMERA_ANGLES,
  PORTRAIT_EXPRESSIONS,
  PORTRAIT_FRAMINGS,
  PORTRAIT_GENDER_PRESENTATIONS,
  PORTRAIT_LIGHTING_MOODS,
  PORTRAIT_PHYSIQUES,
  PORTRAIT_POSES,
  extractExplicitPortraitConstraints,
  formatNpcPortraitPrompt,
  inspectPortraitCollectionCoverage,
  planNpcPortraitComposition,
  type ExplicitPortraitConstraints,
  type GenreStyleBucket,
  type PortraitAxisOption,
  type PortraitCollectionCoverage,
  type PortraitCompositionAxis,
  type PortraitCompositionChip,
  type PortraitCompositionOptions,
  type PortraitCompositionPlan,
  type PortraitLightingOption,
  type PortraitPoseOption,
  type PortraitProposalInput,
} from "./portrait-diversity";
