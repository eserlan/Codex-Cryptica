import {
  assemblePortraitPromptText,
  buildNpcSubjectText,
  extractExplicitAncestry,
  preserveRequestedContextInSubject,
  validateNpcVisualIdentity,
} from "../../../../packages/schema/src/npc-portrait-identity";
import {
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  type AdminNpcVisualIdentity,
  type AdminNpcVisualIdentityMeta,
  type ArtworkGenerateRequest,
} from "../../../../packages/schema/src/admin-artwork";
import { fail, type AdminArtworkEnv } from "./admin-artwork-http";
import {
  IDENTITY_TIMEOUT_MS,
  enrichNpcVisualIdentity,
} from "./admin-artwork-identity";
import { readFeatureFlags, resolveFlagEnvironment } from "./feature-flags";

export type ResolvedGenerateIdentity =
  | {
      readonly prompt: string;
      readonly visualIdentity?: AdminNpcVisualIdentity | null;
      readonly identityMeta?: AdminNpcVisualIdentityMeta;
      readonly promptOverridden: boolean;
      readonly remainingTimeoutMs: number;
    }
  | { readonly error: Response };

function fallbackGeneratePrompt(input: ArtworkGenerateRequest): {
  readonly prompt: string;
  readonly promptOverridden: boolean;
} {
  const candidate = input.npcCandidate;
  if (!candidate) return { prompt: input.prompt, promptOverridden: true };
  const preserved = preserveRequestedContextInSubject(
    candidate.proposal,
    input.prompt,
  );
  if (preserved === input.prompt) {
    return { prompt: input.prompt, promptOverridden: true };
  }
  const clauses = candidate.clauses;
  const prompt = assemblePortraitPromptText(
    candidate.proposal.genre,
    clauses?.lightingMood,
    [
      buildNpcSubjectText(candidate.proposal),
      clauses?.expression,
      clauses?.pose,
      clauses?.framing,
      clauses?.cameraAngle,
    ],
  );
  return { prompt, promptOverridden: true };
}

/**
 * Resolves the effective NPC prompt and visual identity for `/api/admin/artwork/generate`:
 * validates supplied identities, runs bounded inline enrichment when pending,
 * and preserves requested identity context in both enriched and fallback paths.
 */
export async function resolveGenerateIdentity(
  request: Request,
  env: AdminArtworkEnv,
  input: ArtworkGenerateRequest,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<ResolvedGenerateIdentity> {
  if (input.visualIdentity) {
    if (input.npcCandidate) {
      const flags = await readFeatureFlags(
        env,
        resolveFlagEnvironment(request),
      );
      const proposal = input.npcCandidate.proposal;
      const validation = validateNpcVisualIdentity(
        input.visualIdentity,
        proposal,
        {
          composition: input.npcCandidate.composition,
          explicit: {
            ancestry: extractExplicitAncestry(proposal),
            ...(proposal.identityContext
              ? { identityContext: proposal.identityContext }
              : {}),
          },
          enforceAncestryConflicts: flags.npcAncestryConflicts,
        },
      );
      if (!validation.ok) {
        return {
          error: fail(
            request,
            "The supplied visual identity conflicts with the NPC proposal or composition.",
            400,
            env,
            "INVALID_VISUAL_IDENTITY",
          ),
        };
      }
    }
    return {
      prompt: input.prompt,
      visualIdentity: input.visualIdentity,
      identityMeta: input.visualIdentityMeta ?? {
        schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "llm",
        model: "luna-fast",
      },
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (input.visualIdentityMeta?.source === "fallback") {
    return {
      prompt: input.prompt,
      identityMeta: input.visualIdentityMeta,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (input.promptEdited || !input.npcCandidate) {
    return {
      prompt: input.prompt,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }

  const flags = await readFeatureFlags(env, resolveFlagEnvironment(request));
  const startedAt = Date.now();
  const enrichment = await enrichNpcVisualIdentity(input.npcCandidate, env, {
    fetchImpl,
    signal: request.signal,
    timeoutMs: Math.min(IDENTITY_TIMEOUT_MS, timeoutMs),
    enforceAncestryConflicts: flags.npcAncestryConflicts,
  });
  if (enrichment.status === "aborted") {
    return {
      error: fail(
        request,
        "Generation cancelled",
        499,
        env,
        "GENERATION_CANCELLED",
      ),
    };
  }
  const remainingTimeoutMs = Math.max(1, timeoutMs - (Date.now() - startedAt));
  if (enrichment.status === "ready") {
    return {
      prompt: enrichment.prompt,
      visualIdentity: enrichment.identity,
      identityMeta: enrichment.meta,
      promptOverridden: true,
      remainingTimeoutMs,
    };
  }
  const fallback = fallbackGeneratePrompt(input);
  return {
    prompt: fallback.prompt,
    visualIdentity: null,
    identityMeta: enrichment.meta,
    promptOverridden: fallback.promptOverridden,
    remainingTimeoutMs,
  };
}
