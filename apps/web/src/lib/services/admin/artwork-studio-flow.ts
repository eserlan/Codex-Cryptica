import {
  monsterIdentityFirst,
  type IntendedPortraitComposition,
} from "@codex/adventure-artwork-engine";
import {
  buildPortraitCollectionSummary,
  summarizeNpcVisualIdentity,
  type NpcVisualIdentity,
} from "@codex/adventure-artwork-engine/curation";
import type {
  ArtworkCatalogueGenre,
  ArtworkGapType,
  OpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { ARTWORK_ID_PATTERN, type AdminNpcVisualIdentityMeta } from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import type { ArtworkStudioService } from "./artwork-studio";
import {
  clearStoredStudioIdentity,
  readStoredStudioIdentity,
  resolveStudioCompositionVariation,
  resolveStudioIdentity,
} from "./artwork-studio-identity";
import {
  culturalContextFromIdentityContext,
  mergeCulturalContextIntoIdentity,
  parseCulturalContextInput,
} from "./artwork-studio-cultural-context";
import {
  blankStudioSeed,
  housePrompt,
  MAX_CATALOGUE_ID_LENGTH,
  parseCueInput,
  planNpcHousePrompt,
  studioSeedToProposal,
  type StudioSeed,
} from "./artwork-studio-seed";

export function prepareBlankStudioSeed(
  storage: StorageLike | null | undefined,
  currentSeed: StudioSeed,
  catalogue: readonly OpenCatalogueAsset[],
  currentComposition?: Required<IntendedPortraitComposition> | null,
): StudioSeed {
  clearStudioSeedIdentityCache(
    storage,
    currentSeed,
    catalogue,
    currentComposition,
  );
  const next = blankStudioSeed("npc", "fantasy");
  clearStudioSeedIdentityCache(storage, next, catalogue);
  return next;
}

export * from "./artwork-studio-prompt";

export interface StudioCueInputs {
  readonly primary: string;
  readonly demographic: string;
  readonly setting: string;
  readonly mood: string;
  readonly time: string;
  readonly feature: string;
  readonly culturalContext: string;
  readonly excludes: string;
}

export const EMPTY_CUE_INPUTS: StudioCueInputs = {
  primary: "",
  demographic: "",
  setting: "",
  mood: "",
  time: "",
  feature: "",
  culturalContext: "",
  excludes: "",
};

export function cueInputsFromSeed(seed: StudioSeed): StudioCueInputs {
  return {
    primary: seed.primaryCues.join(", "),
    demographic: seed.demographicCues.join(", "),
    setting: seed.settingCues.join(", "),
    mood: seed.moodCues.join(", "),
    time: seed.timeCues.join(", "),
    feature: seed.featureCues.join(", "),
    culturalContext: culturalContextFromIdentityContext(
      seed.identityContext,
    ).join(", "),
    excludes: seed.excludes.join(", "),
  };
}

export function deriveSeedFromInputs(
  base: StudioSeed,
  type: ArtworkGapType,
  genre: ArtworkCatalogueGenre,
  inputs: StudioCueInputs,
): {
  seed: StudioSeed;
  cueErrors: string[];
  culturalContextOverLimit: boolean;
} {
  const parsed = {
    primary: parseCueInput(inputs.primary),
    demographic: parseCueInput(inputs.demographic),
    setting: parseCueInput(inputs.setting),
    mood: parseCueInput(inputs.mood),
    time: parseCueInput(inputs.time),
    feature: parseCueInput(inputs.feature),
    excludes: parseCueInput(inputs.excludes),
  };
  const cultural =
    type === "npc"
      ? parseCulturalContextInput(inputs.culturalContext)
      : { values: [], invalid: [], overLimit: false };
  const identityContext =
    type === "npc"
      ? mergeCulturalContextIntoIdentity(base.identityContext, cultural.values)
      : undefined;
  return {
    cueErrors: [
      ...Object.values(parsed).flatMap((f) => f.invalid),
      ...cultural.invalid,
    ],
    culturalContextOverLimit: cultural.overLimit,
    seed: {
      key: base.key,
      ...(base.gapKey ? { gapKey: base.gapKey } : {}),
      type,
      genre,
      primaryCues:
        type === "monster"
          ? monsterIdentityFirst(parsed.primary.cues)
          : parsed.primary.cues,
      demographicCues: type === "npc" ? parsed.demographic.cues : [],
      settingCues: parsed.setting.cues,
      moodCues: parsed.mood.cues,
      timeCues: parsed.time.cues,
      featureCues: type === "npc" ? parsed.feature.cues : [],
      excludes: parsed.excludes.cues,
      ...(identityContext ? { identityContext } : {}),
    },
  };
}

export function studioIdProblem(
  rawId: string,
  existingIds: ReadonlySet<string>,
): string {
  const trimmed = rawId.trim();
  if (!ARTWORK_ID_PATTERN.test(trimmed)) {
    return "ID must match <prefix>-<genre>-<name>-NN.";
  }
  if (trimmed.length > MAX_CATALOGUE_ID_LENGTH) {
    return `ID must be ${MAX_CATALOGUE_ID_LENGTH} characters or fewer.`;
  }
  if (existingIds.has(trimmed)) {
    return `"${trimmed}" already exists in catalogue.`;
  }
  return "";
}

export type LockedIdentityAxes = Pick<
  IntendedPortraitComposition,
  "age" | "physique" | "genderPresentation"
>;

export function lockIdentityAxes(
  composition: Required<IntendedPortraitComposition>,
): LockedIdentityAxes {
  return {
    age: composition.age,
    physique: composition.physique,
    genderPresentation: composition.genderPresentation,
  };
}

function restoreCachedStudioNpc(
  storage: StorageLike | null | undefined,
  seed: StudioSeed,
  catalogue: readonly OpenCatalogueAsset[],
) {
  if (seed.type !== "npc" || seed.prompt) return null;
  const initialPlan = planNpcHousePrompt(seed, {
    catalogue,
    variantIndex: 0,
  }).plan;
  const cached = readStoredStudioIdentity(
    storage,
    seed.key,
    initialPlan.composition,
    seed.identityContext,
  );
  if (
    !cached ||
    cached.status !== "ready" ||
    !cached.identity ||
    !cached.prompt
  ) {
    return null;
  }
  return {
    identity: cached.identity,
    meta: cached.meta,
    lockedAxes: lockIdentityAxes(initialPlan.composition),
    prompt: cached.prompt,
  };
}

export function resolveStudioSeedInitialState(
  storage: StorageLike | null | undefined,
  next: StudioSeed,
  catalogue: readonly OpenCatalogueAsset[],
) {
  const restored = restoreCachedStudioNpc(storage, next, catalogue);
  const prompt =
    next.prompt ??
    restored?.prompt ??
    housePrompt(next, { catalogue, variantIndex: 0 });
  return {
    acceptedIdentity: restored?.identity ?? null,
    identityMeta: restored?.meta ?? null,
    lockedIdentityAxes: restored?.lockedAxes ?? null,
    identityState: (restored ? "ready" : "idle") as "ready" | "idle",
    promptDirty: Boolean(next.prompt),
    prompt,
  };
}

function clearStudioSeedIdentityCache(
  storage: StorageLike | null | undefined,
  seed: StudioSeed,
  catalogue: readonly OpenCatalogueAsset[],
  currentComposition?: Required<IntendedPortraitComposition> | null,
): void {
  if (currentComposition) {
    clearStoredStudioIdentity(
      storage,
      seed.key,
      currentComposition,
      seed.identityContext,
    );
  }
  if (seed.type === "npc") {
    const initialPlan = planNpcHousePrompt(seed, {
      catalogue,
      variantIndex: 0,
    }).plan;
    clearStoredStudioIdentity(
      storage,
      seed.key,
      initialPlan.composition,
      seed.identityContext,
    );
  }
}

export async function runStudioIdentityEnrichment(opts: {
  readonly service: Pick<ArtworkStudioService, "enrichIdentity">;
  readonly storage: StorageLike | null | undefined;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly catalogue: readonly OpenCatalogueAsset[];
  readonly variantIndex: number;
  readonly previousIdentity: NpcVisualIdentity | null;
  readonly reviewer: string;
  readonly signal: AbortSignal;
}): Promise<{
  readonly identity: NpcVisualIdentity | null;
  readonly meta: AdminNpcVisualIdentityMeta;
  readonly status: "ready" | "fallback";
  readonly lockedAxes: LockedIdentityAxes | null;
  readonly prompt: string;
} | null> {
  const previousSummary = opts.previousIdentity
    ? summarizeNpcVisualIdentity(opts.previousIdentity)
    : undefined;
  const nextPlan = planNpcHousePrompt(opts.seed, {
    catalogue: opts.catalogue,
    variantIndex: opts.variantIndex,
  });
  const proposal = studioSeedToProposal(opts.seed);
  const collectionSummary = buildPortraitCollectionSummary(
    opts.catalogue,
    proposal,
  );
  const resolved = await resolveStudioIdentity({
    service: opts.service,
    storage: opts.storage,
    token: opts.token,
    proposal,
    composition: nextPlan.plan.composition,
    clauses: nextPlan.plan.clauses,
    previousSummary,
    collectionSummary,
    reviewer: opts.reviewer,
    forceRoll: true,
    signal: opts.signal,
  });
  if (!resolved) return null;
  if (resolved.status === "ready" && resolved.identity && resolved.prompt) {
    return {
      identity: resolved.identity,
      meta: resolved.meta,
      status: "ready",
      lockedAxes: lockIdentityAxes(nextPlan.plan.composition),
      prompt: resolved.prompt,
    };
  }
  return {
    identity: null,
    meta: resolved.meta,
    status: "fallback",
    lockedAxes: null,
    prompt: housePrompt(opts.seed, {
      catalogue: opts.catalogue,
      variantIndex: opts.variantIndex,
      identity: null,
      composition: nextPlan.plan.composition,
    }),
  };
}

async function runStudioCompositionVariation(opts: {
  readonly service: Pick<ArtworkStudioService, "enrichIdentity">;
  readonly storage: StorageLike | null | undefined;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly catalogue: readonly OpenCatalogueAsset[];
  readonly variantIndex: number;
  readonly lockedAxes: LockedIdentityAxes | null;
  readonly preservedIdentity: NpcVisualIdentity;
  readonly reviewer: string;
  readonly signal: AbortSignal;
}): Promise<{
  readonly identity: NpcVisualIdentity;
  readonly meta: AdminNpcVisualIdentityMeta | null;
  readonly prompt: string;
  readonly notice: string;
} | null> {
  const nextPlan = planNpcHousePrompt(opts.seed, {
    catalogue: opts.catalogue,
    variantIndex: opts.variantIndex,
    ...(opts.lockedAxes ? { lockedAxes: opts.lockedAxes } : {}),
  });
  const resolved = await resolveStudioCompositionVariation({
    service: opts.service,
    storage: opts.storage,
    token: opts.token,
    proposal: studioSeedToProposal(opts.seed),
    composition: nextPlan.plan.composition,
    clauses: nextPlan.plan.clauses,
    preservedIdentity: opts.preservedIdentity,
    reviewer: opts.reviewer,
    signal: opts.signal,
  });
  if (!resolved) return null;
  if (resolved.status === "ready" && resolved.identity && resolved.prompt) {
    return {
      identity: resolved.identity,
      meta: resolved.meta,
      prompt: resolved.prompt,
      notice: "",
    };
  }
  return {
    identity: opts.preservedIdentity,
    meta: null,
    prompt: housePrompt(opts.seed, {
      catalogue: opts.catalogue,
      variantIndex: opts.variantIndex,
      identity: opts.preservedIdentity,
      composition: nextPlan.plan.composition,
    }),
    notice:
      "Could not re-author variation with AI; kept existing identity with procedural framing.",
  };
}

export async function resolveNpcVaryStep(opts: {
  readonly service: Pick<ArtworkStudioService, "enrichIdentity">;
  readonly storage: StorageLike | null | undefined;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly catalogue: readonly OpenCatalogueAsset[];
  readonly variantIndex: number;
  readonly lockedAxes: LockedIdentityAxes | null;
  readonly preservedIdentity: NpcVisualIdentity | null;
  readonly reviewer: string;
  readonly signal: AbortSignal;
}) {
  if (!opts.preservedIdentity) {
    return {
      identity: null,
      meta: null,
      status: "idle" as const,
      prompt: planNpcHousePrompt(opts.seed, {
        catalogue: opts.catalogue,
        variantIndex: opts.variantIndex,
        ...(opts.lockedAxes ? { lockedAxes: opts.lockedAxes } : {}),
      }).prompt,
    };
  }
  const outcome = await runStudioCompositionVariation({
    ...opts,
    preservedIdentity: opts.preservedIdentity,
  });
  return outcome ? { ...outcome, status: "ready" as const } : null;
}
