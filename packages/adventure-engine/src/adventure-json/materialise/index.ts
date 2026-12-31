export {
  buildAdventureMaterialisationPlan,
  createAdventureMaterialisationPlan,
  MAX_ADVENTURE_JSON_BYTES,
  MAX_CLUE_EXPANSION_CHARS,
  MAX_MATERIALISE_EDGES,
  MAX_SNAPSHOT_CHARS,
} from "./build-plan";
export {
  buildExistingEntityIndex,
  matchEntityTarget,
  normalizeMatchName,
  validateConfirmedReuseTargets,
} from "./entity-matcher";
export {
  allocateAdventureLabel,
  assertNoUnsafeKeys,
  buildNodeKey,
  buildVaultConnectionDedupeKey,
  escapeEntryText,
  findUnsafeKeyError,
  formatFencedCodeBlock,
  MAX_ADVENTURE_SLUG_CHARS,
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
  normalizeEntityLabels,
  type AllocateAdventureLabelOptions,
} from "./labels-and-ids";
export { adaptOneShotInput } from "./one-shot-adapter";
export { planConnectionEdges } from "./plan-edges";
export { planEntityNodes } from "./plan-nodes";
export {
  extractAdventureJsonUnknownFields,
  extractLegacyPackageUnknownFields,
  extractUnknownFieldsForShape,
} from "./unknown-fields";
export type {
  AdventureMaterialisationInput,
  AdventureMaterialisationPlan,
  AdventureMaterialisationResult,
  EntityMatchCandidate,
  EntityMatchDecision,
  EntityMatchStatus,
  ExistingEntitySummary,
  MaterialisableOneShotInput,
  MaterialisableOneShotNpc,
  MaterialisableOneShotScene,
  MaterialisableOneShotWhereabout,
  MaterialisationDocument,
  MaterialisationError,
  MaterialisationErrorCode,
  MaterialisationWarning,
  MaterialisationWarningCode,
  MaterialisedAdventureSource,
  PlannedConnectionEdge,
  PlannedEntityNode,
  PlanOptions,
  ReusedEntityPlan,
  SourceFormat,
  SourceRole,
} from "./types";
