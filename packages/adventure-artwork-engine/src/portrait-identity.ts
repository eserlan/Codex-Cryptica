import {
  assemblePortraitFromClauses,
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  getNpcVisualIdentityJsonSchema,
  summarizeNpcVisualIdentity,
  validateNpcVisualIdentity,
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
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
} from "./portrait-identity-schema";

export type NpcIdentityCandidate = NpcIdentityCandidateData;

export {
  buildNpcSubjectText,
  buildNpcVisualIdentityMessages,
  getNpcVisualIdentityJsonSchema,
  summarizeNpcVisualIdentity,
  validateNpcVisualIdentity,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  type NpcIdentityLlmMessage,
  type NpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityProvenance,
  type NpcVisualIdentitySource,
  type NpcVisualIdentityValidationResult,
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

  const prompt = assemblePortraitFromClauses(
    proposal,
    subjectText,
    identity,
    plan.clauses,
  );
  return { prompt, plan };
}
