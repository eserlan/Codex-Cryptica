import {
  type IdentityValidationContext,
  type NpcPortraitEnrichmentValidationResult,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import { resolveIdentityValidationMeta } from "./npc-portrait-identity-helpers";
import { validateNpcVisualIdentity } from "./npc-visual-identity-validation";
import { checkPromptFormatAndArtefacts } from "./npc-portrait-identity-prompt-format";
import { checkPromptSourceRequirements } from "./npc-portrait-identity-prompt-source";
import { checkPromptCompositionAndGenre } from "./npc-portrait-identity-prompt-composition";
import { checkPromptIdentityConsistency } from "./npc-portrait-identity-consistency";
export { validateNpcVisualIdentity } from "./npc-visual-identity-validation";

/** Validates portrait enrichment against proposal, composition and identity constraints. */
export function validateNpcPortraitEnrichment(
  raw: unknown,
  proposal: PortraitProposalLike,
  context: IdentityValidationContext,
): NpcPortraitEnrichmentValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      issues: [
        "Portrait enrichment must be a JSON object with prompt and identity",
      ],
    };
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.prompt !== "string") {
    return { ok: false, issues: ['Enrichment requires a string "prompt"'] };
  }
  const prompt = record.prompt.trim();
  const issues: string[] = [];

  const identityResult = validateNpcVisualIdentity(
    record.identity,
    proposal,
    context,
  );
  if (!identityResult.ok) {
    issues.push(...identityResult.issues);
  }

  const { tokens, genreBucket, ancestry, identityContext } =
    resolveIdentityValidationMeta(proposal, context);

  checkPromptFormatAndArtefacts(prompt, proposal, issues);
  checkPromptSourceRequirements(
    prompt,
    proposal,
    ancestry,
    identityContext,
    tokens,
    issues,
    context.enforceAncestryConflicts !== false,
  );
  checkPromptCompositionAndGenre(
    prompt,
    context,
    genreBucket,
    tokens,
    issues,
    proposal.genre,
  );
  if (identityResult.ok) {
    checkPromptIdentityConsistency(
      prompt,
      identityResult.value,
      context.preservedIdentity,
      issues,
    );
  }

  return issues.length > 0 || !identityResult.ok
    ? { ok: false, issues }
    : { ok: true, value: { prompt, identity: identityResult.value } };
}
