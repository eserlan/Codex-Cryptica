import type { AIRouteContext } from "./campaign-ai-route-context";
import {
  completeText,
  mergeGeneratorRequest,
} from "./campaign-generator-service-core";
import type {
  AIGeneratorGateway,
  AIPolicy,
  CampaignGeneratorDefinition,
  GeneratedDraft,
  GenerationEvent,
  GeneratorRunRequest,
  OneShotRunMeta,
} from "./campaign-generator-types";
import { generateConceptSeed, type ConceptSeed } from "./concept-seed";
import {
  buildOneShotStageVaultBlocks,
  isOneShotTitleBanned,
  oneShotOptionsFromRequest,
} from "./one-shot-stage-context";
import { runOneShotStages, type OneShotStagedResult } from "./one-shot-staged";
import { oneShotToOutput, resolveOneShot } from "./public-one-shot";
import type { StagedProgressStep } from "./staged-progress";
import { isAbort, throwIfAborted } from "./staged-runtime";

export { oneShotOptionsFromRequest };

export const ONE_SHOT_STAGE_GENERATION_CONFIG = {
  temperature: 0.7,
  topP: 0.9,
  maxOutputTokens: 16384,
  responseMimeType: "application/json",
} as const;

const ONE_SHOT_AVOID_TROPES = [
  "tavern notice board",
  "missing merchant caravan",
  "fetch quest for a lost relic",
];

function buildStageCaller(
  gateway: AIGeneratorGateway,
  defaultSignal?: AbortSignal,
) {
  return async (
    systemInstruction: string,
    userMessage: string,
    stageSignal?: AbortSignal,
  ): Promise<string> => {
    const signal = stageSignal ?? defaultSignal;
    throwIfAborted(signal);
    return completeText(
      await gateway.complete(userMessage, systemInstruction, {
        generationConfig: { ...ONE_SHOT_STAGE_GENERATION_CONFIG },
        disableVaultTools: true,
        interaction: undefined,
        signal,
      }),
    );
  };
}

async function resolveOptionalSeed(
  premise: string | undefined,
  resolved: ReturnType<typeof resolveOneShot>,
  vaultContextCore: string,
  callStage: ReturnType<typeof buildStageCaller>,
  signal?: AbortSignal,
): Promise<ConceptSeed | null> {
  if (premise) return null;
  try {
    return await generateConceptSeed(
      {
        domain: "adventure",
        subType: resolved.emphasis,
        genre: resolved.genre,
        tone: resolved.tone ?? "",
        context: vaultContextCore,
        recent: [],
        avoidTropes: ONE_SHOT_AVOID_TROPES,
      },
      { complete: (sys, msg) => callStage(sys, msg), signal },
    );
  } catch (err) {
    if (isAbort(err, signal)) throw err;
    return null;
  }
}

function buildOneShotMeta(result: OneShotStagedResult): OneShotRunMeta {
  return {
    aiFallback: false,
    ...(result.reviewSkipped ? { aiReviewSkipped: true } : {}),
    ...(result.fallbackParts.length
      ? { aiPartialFallback: result.fallbackParts }
      : {}),
    ...(result.coverLocation ? { coverLocation: result.coverLocation } : {}),
    ...(result.visualCues?.length ? { visualCues: result.visualCues } : {}),
    ...(result.visualCueGroups
      ? { visualCueGroups: result.visualCueGroups }
      : {}),
  };
}

function toOneShotDraft(
  generator: CampaignGeneratorDefinition,
  request: GeneratorRunRequest,
  result: OneShotStagedResult,
): GeneratedDraft {
  const output = oneShotToOutput(result.adventure);
  return generator.mapOutputToDraft(
    {
      title: output.title,
      summary: output.summary ?? "",
      content: output.content,
      lore: output.lore,
      labels: output.labels,
      oneShot: output.oneShot,
      oneShotMeta: buildOneShotMeta(result),
    },
    request,
  );
}

async function runOneShotPipeline(
  gateway: AIGeneratorGateway,
  generator: CampaignGeneratorDefinition,
  request: GeneratorRunRequest,
  options: {
    signal?: AbortSignal;
    bannedNames?: Iterable<string>;
    onProgress?: (steps: StagedProgressStep[]) => void;
  } = {},
): Promise<GeneratedDraft | null> {
  throwIfAborted(options.signal);
  const oneShotOptions = oneShotOptionsFromRequest(request);
  const resolved = resolveOneShot(oneShotOptions);
  const vaultBlocks = buildOneShotStageVaultBlocks(request);
  const callStage = buildStageCaller(gateway, options.signal);
  const seed = await resolveOptionalSeed(
    resolved.premise,
    resolved,
    vaultBlocks.core,
    callStage,
    options.signal,
  );
  const result = await runOneShotStages(oneShotOptions, {
    call: ({ systemInstruction, userMessage }, stageSignal) =>
      callStage(systemInstruction, userMessage, stageSignal),
    signal: options.signal,
    onProgress: options.onProgress,
    seed,
    vaultBlocks,
  });
  if (
    isOneShotTitleBanned(result.adventure.title, request, options.bannedNames)
  ) {
    return null;
  }
  return toOneShotDraft(generator, request, result);
}

/** Staged in-app one-shot AI generation; rethrows aborts, returns null on failure. */
export async function generateOneShotWithAI(
  ctx: AIRouteContext,
  generator: CampaignGeneratorDefinition,
  request: GeneratorRunRequest,
  bannedNames: Set<string>,
  signal?: AbortSignal,
): Promise<GeneratedDraft | null> {
  try {
    return await runOneShotPipeline(ctx.gateway, generator, request, {
      signal,
      bannedNames,
    });
  } catch (err) {
    if (isAbort(err, signal)) throw err;
    return null;
  }
}

function phaseLabelFor(steps: StagedProgressStep[]): string {
  const active = steps.find((step) => step.status === "active");
  if (!active) return "Finalising one-shot adventure";
  return active.detail ? `${active.label} (${active.detail})` : active.label;
}

export interface StreamOneShotDeps {
  aiPolicy: AIPolicy;
  aiGateway?: AIGeneratorGateway;
  generator: CampaignGeneratorDefinition;
  generateDraft: (
    request: GeneratorRunRequest,
    signal?: AbortSignal,
  ) => Promise<GeneratedDraft>;
}

function canRunOneShotAI(
  request: GeneratorRunRequest,
  deps: StreamOneShotDeps,
): boolean {
  return Boolean(
    request.useAI &&
    deps.aiPolicy.isEnabled &&
    deps.aiPolicy.isAvailable &&
    deps.aiGateway,
  );
}

function createPhaseQueue() {
  const events: GenerationEvent[] = [];
  let wake: (() => void) | undefined;
  let finished = false;
  let aborted = false;

  const notify = () => {
    wake?.();
    wake = undefined;
  };

  return {
    enqueue: (event: GenerationEvent) => {
      events.push(event);
      notify();
    },
    finish: (wasAborted: boolean) => {
      if (wasAborted) aborted = true;
      finished = true;
      notify();
    },
    hasMore: () => !finished || events.length > 0,
    nextEvent: () => events.shift(),
    wait: () => new Promise<void>((resolve) => (wake = resolve)),
    isAborted: () => aborted,
  };
}

function withOneShotAiFallback(
  draft: GeneratedDraft,
  aiFallback: boolean,
): GeneratedDraft {
  if (!aiFallback) return draft;
  return {
    ...draft,
    oneShotMeta: { ...draft.oneShotMeta, aiFallback: true },
  };
}

/**
 * Streams 6-step staged progress events (`type: "phase"` with `steps`) and a
 * final `{ type: "draft" }` event for campaign one-shot generation.
 */
export async function* streamCampaignOneShot(
  request: GeneratorRunRequest,
  deps: StreamOneShotDeps,
  signal?: AbortSignal,
): AsyncGenerator<GenerationEvent | { type: "draft"; draft: GeneratedDraft }> {
  if (signal?.aborted) return;
  yield { type: "started" };

  const mergedRequest = mergeGeneratorRequest(request, "one-shot");
  if (!canRunOneShotAI(mergedRequest, deps)) {
    const draft = withOneShotAiFallback(
      await deps.generateDraft({ ...mergedRequest, useAI: false }, signal),
      Boolean(mergedRequest.useAI),
    );
    if (!signal?.aborted) yield { type: "draft", draft };
    return;
  }

  const queue = createPhaseQueue();
  let wasAborted = false;
  const task = runOneShotPipeline(
    deps.aiGateway!,
    deps.generator,
    mergedRequest,
    {
      signal,
      onProgress: (steps) =>
        queue.enqueue({ type: "phase", label: phaseLabelFor(steps), steps }),
    },
  )
    .catch((err) => {
      wasAborted = isAbort(err, signal);
      return null;
    })
    .finally(() => queue.finish(wasAborted));

  while (queue.hasMore()) {
    if (signal?.aborted || queue.isAborted()) return;
    const event = queue.nextEvent();
    if (event) yield event;
    else await queue.wait();
  }

  const draft = await task;
  if (signal?.aborted || queue.isAborted()) return;
  const finalDraft =
    draft ??
    withOneShotAiFallback(
      await deps.generateDraft({ ...mergedRequest, useAI: false }, signal),
      true,
    );
  if (!signal?.aborted) yield { type: "draft", draft: finalDraft };
}
