import type {
  NpcVisualIdentity,
  PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import type { ArtworkGapType } from "@codex/adventure-artwork-engine/gaps-contract";
import {
  NON_NPC_PROMPT_VERSION,
  type AdminArtworkPromptMeta,
  type AdminNpcVisualIdentityMeta,
} from "schema";
import {
  buildNonNpcPromptCandidate,
  executeStudioGeneration,
  type ArtworkStudioService,
  type ExecuteStudioGenerationOptions,
  type StudioGenerationOutcome,
} from "./artwork-studio";
import type { StudioSeed } from "./artwork-studio-seed";

export async function runStudioPromptEnhancement(opts: {
  readonly service: Pick<ArtworkStudioService, "enhancePrompt">;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly currentPrompt: string;
  readonly promptDirty: boolean;
  readonly reviewer: string;
  readonly signal: AbortSignal;
}): Promise<{
  readonly status: "ready" | "fallback";
  readonly prompt: string | null;
  readonly meta: AdminArtworkPromptMeta;
  readonly notice: string;
} | null> {
  const candidate = buildNonNpcPromptCandidate(
    opts.seed,
    opts.currentPrompt,
    opts.promptDirty,
  );
  if (!candidate) return null;
  const actor = opts.reviewer.trim();
  try {
    const res = await opts.service.enhancePrompt(
      opts.token,
      { ...candidate, ...(actor ? { reviewer: actor } : {}) },
      opts.signal,
    );
    if (opts.signal.aborted) return null;
    if (res.status === "ready" && res.prompt) {
      return {
        status: "ready",
        prompt: res.prompt,
        meta: res.meta,
        notice: res.auditFailed
          ? "Prompt enhanced, but the audit log could not record it."
          : "",
      };
    }
    return {
      status: "fallback",
      prompt: null,
      meta: res.meta,
      notice:
        "AI prompt enhancement was unavailable; kept your existing prompt.",
    };
  } catch (cause) {
    if (opts.signal.aborted) return null;
    const isTimeout = cause instanceof Error && cause.name === "TimeoutError";
    return {
      status: "fallback",
      prompt: null,
      meta: {
        promptVersion: NON_NPC_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: isTimeout ? "timeout" : "upstream-error",
      },
      notice: isTimeout
        ? "AI prompt enhancement timed out; kept your existing prompt."
        : "Could not reach AI prompt enhancement; kept your existing prompt.",
    };
  }
}

export type StudioGenerationArgsInput = Omit<
  ExecuteStudioGenerationOptions,
  "composition" | "chips" | "identity" | "identityMeta" | "planClauses"
> & {
  readonly promptMeta: AdminArtworkPromptMeta | null;
  readonly plan: PortraitCompositionPlan | null;
  readonly acceptedIdentity: NpcVisualIdentity | null;
  readonly identityMeta: AdminNpcVisualIdentityMeta | null;
};

function buildStudioGenerationArgs(
  opts: StudioGenerationArgsInput,
): ExecuteStudioGenerationOptions {
  return {
    ...opts,
    composition: opts.plan ? opts.plan.composition : null,
    chips: opts.plan ? opts.plan.chips : null,
    identity: opts.acceptedIdentity,
    identityMeta: opts.identityMeta,
    planClauses: opts.plan ? opts.plan.clauses : null,
  };
}

function resolveStudioGenerationNotice(
  outcome: Pick<StudioGenerationOutcome, "auditFailed" | "resolvedPromptMeta">,
  hadPromptMeta: boolean,
  type: ArtworkGapType,
  promptDirty: boolean,
): string {
  if (outcome.auditFailed) {
    return "Generated, but the audit log could not record it.";
  }
  if (
    !hadPromptMeta &&
    outcome.resolvedPromptMeta?.source === "fallback" &&
    type !== "npc" &&
    !promptDirty
  ) {
    return "AI prompt enhancement was unavailable; generated image using the base prompt.";
  }
  return "";
}

export async function runStudioGeneration(
  opts: StudioGenerationArgsInput,
): Promise<{
  readonly outcome: StudioGenerationOutcome;
  readonly notice: string;
} | null> {
  const hadPromptMeta = Boolean(opts.promptMeta);
  const outcome = await executeStudioGeneration(
    buildStudioGenerationArgs(opts),
  );
  if (!outcome) return null;
  return {
    outcome,
    notice: resolveStudioGenerationNotice(
      outcome,
      hadPromptMeta,
      opts.seed.type,
      opts.promptDirty,
    ),
  };
}
