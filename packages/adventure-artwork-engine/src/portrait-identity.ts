import {
  assemblePortraitFromClauses,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  getNpcVisualIdentityJsonSchema,
  summarizeNpcVisualIdentity,
  validateNpcVisualIdentity,
  type BuildNpcSubjectTextOptions,
  type NpcIdentityCandidateData,
  type NpcIdentityLlmMessage,
  type NpcVisualIdentityValidationResult,
} from "../../schema/src/npc-portrait-identity";
import type { IntendedPortraitComposition } from "./catalogue";
import {
  formatNpcPortraitPrompt,
  planForNpcComposition,
  planNpcPortraitComposition,
  type PortraitCompositionOptions,
  type PortraitCompositionPlan,
  type PortraitProposalInput,
} from "./portrait-diversity";
import {
  INTENDED_IDENTITY_MAX_BYTES,
  IntendedPortraitIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  REVIEWED_IDENTITY_MAX_BYTES,
  REVIEWED_IDENTITY_STATES,
  ReviewedIdentityVisibleFeaturesSchema,
  ReviewedPortraitIdentitySchema,
  toIntendedPortraitIdentity,
  type IntendedPortraitIdentity,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
  type ReviewedIdentityState,
  type ReviewedIdentityVisibleFeatures,
  type ReviewedPortraitIdentity,
} from "./portrait-identity-schema";

export type NpcIdentityCandidate = NpcIdentityCandidateData;

export {
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  getNpcVisualIdentityJsonSchema,
  summarizeNpcVisualIdentity,
  validateNpcVisualIdentity,
  INTENDED_IDENTITY_MAX_BYTES,
  IntendedPortraitIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  REVIEWED_IDENTITY_MAX_BYTES,
  REVIEWED_IDENTITY_STATES,
  ReviewedIdentityVisibleFeaturesSchema,
  ReviewedPortraitIdentitySchema,
  toIntendedPortraitIdentity,
  type BuildNpcSubjectTextOptions,
  type IntendedPortraitIdentity,
  type NpcIdentityLlmMessage,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
  type NpcVisualIdentityValidationResult,
  type ReviewedIdentityState,
  type ReviewedIdentityVisibleFeatures,
  type ReviewedPortraitIdentity,
};

export interface AssembleNpcPortraitOptions extends PortraitCompositionOptions {
  readonly identity?: NpcVisualIdentity | null;
  readonly composition?: Required<IntendedPortraitComposition>;
}

/**
 * Deterministically assembles the final NPC portrait prompt from the proposal,
 * #5944 composition plan, and optional validated visual identity. When `identity`
 * is absent/null, delegates directly to `formatNpcPortraitPrompt()` for exact parity.
 */
export function assembleNpcPortraitPrompt(
  proposal: PortraitProposalInput,
  subjectText: string,
  options: AssembleNpcPortraitOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  const identity = options.identity ?? null;
  if (!identity) {
    return formatNpcPortraitPrompt(proposal, subjectText, options);
  }
  const plan = options.composition
    ? planForNpcComposition(proposal, options.composition)
    : planNpcPortraitComposition(proposal, options);

  const defaultFullSubject = buildNpcSubjectText(proposal);
  const effectiveSubject =
    subjectText.trim() === defaultFullSubject.trim()
      ? buildNpcSubjectText(proposal, { includeExplicitAppearance: false })
      : subjectText;

  const prompt = assemblePortraitFromClauses(
    proposal,
    effectiveSubject,
    identity,
    plan.clauses,
  );
  return { prompt, plan };
}
