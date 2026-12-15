import type { IntendedPortraitComposition } from "@codex/adventure-artwork-engine";
import {
  buildPortraitCollectionSummary,
  summarizeNpcVisualIdentity,
  type NpcVisualIdentity,
} from "@codex/adventure-artwork-engine/curation";
import type { ReviewedPortraitIdentity } from "@codex/adventure-artwork-engine";
import type {
  ArtworkCatalogueGenre,
  ArtworkGapType,
  OpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { ARTWORK_ID_PATTERN, type AdminNpcVisualIdentityMeta } from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import {
  publishStudioToCatalogue,
  validateStudioDraftForPublish,
  type ArtworkStudioService,
  type StudioGeneratedMeta,
} from "./artwork-studio";
import type { ArtworkCatalogueService } from "./artwork-catalogue";
import type { ArtworkGapsService } from "./artwork-gaps";
import {
  clearStoredStudioIdentity,
  readStoredStudioIdentity,
  resolveStudioCompositionVariation,
  resolveStudioIdentity,
} from "./artwork-studio-identity";
import {
  housePrompt,
  parseCueInput,
  parseStudioCrop,
  planNpcHousePrompt,
  studioSeedToProposal,
  type StudioSeed,
} from "./artwork-studio-seed";
import type { EncodedVariant } from "./webp-variants";

export interface StudioCueInputs {
  readonly primary: string;
  readonly demographic: string;
  readonly setting: string;
  readonly mood: string;
  readonly time: string;
  readonly feature: string;
  readonly excludes: string;
}

export const EMPTY_CUE_INPUTS: StudioCueInputs = {
  primary: "",
  demographic: "",
  setting: "",
  mood: "",
  time: "",
  feature: "",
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
    excludes: seed.excludes.join(", "),
  };
}

export function deriveSeedFromInputs(
  base: StudioSeed,
  type: ArtworkGapType,
  genre: ArtworkCatalogueGenre,
  inputs: StudioCueInputs,
): { seed: StudioSeed; cueErrors: string[] } {
  const parsed = {
    primary: parseCueInput(inputs.primary),
    demographic: parseCueInput(inputs.demographic),
    setting: parseCueInput(inputs.setting),
    mood: parseCueInput(inputs.mood),
    time: parseCueInput(inputs.time),
    feature: parseCueInput(inputs.feature),
    excludes: parseCueInput(inputs.excludes),
  };
  return {
    cueErrors: Object.values(parsed).flatMap((f) => f.invalid),
    seed: {
      key: base.key,
      ...(base.gapKey ? { gapKey: base.gapKey } : {}),
      type,
      genre,
      primaryCues: parsed.primary.cues,
      demographicCues: type === "npc" ? parsed.demographic.cues : [],
      settingCues: parsed.setting.cues,
      moodCues: parsed.mood.cues,
      timeCues: parsed.time.cues,
      featureCues: type === "npc" ? parsed.feature.cues : [],
      excludes: parsed.excludes.cues,
      ...(type === "npc" && base.identityContext
        ? { identityContext: base.identityContext }
        : {}),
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

export function clearStudioSeedIdentityCache(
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

export async function runStudioCompositionVariation(opts: {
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

export async function executeStudioPublish(opts: {
  readonly studioService: ArtworkStudioService;
  readonly catalogueService: ArtworkCatalogueService;
  readonly gapsService: ArtworkGapsService;
  readonly identityStorage: StorageLike | null | undefined;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly id: string;
  readonly alt: string;
  readonly cropX: string;
  readonly cropY: string;
  readonly variants: Record<"preview" | "display", EncodedVariant> | null;
  readonly meta: StudioGeneratedMeta | null;
  readonly identityReview: ReviewedPortraitIdentity | null;
  readonly reviewer: string;
  readonly existingIds: ReadonlySet<string>;
  readonly busy?: boolean;
  readonly blocked?: boolean;
}): Promise<
  | { readonly ok: false; readonly error: string | null }
  | {
      readonly ok: true;
      readonly asset: OpenCatalogueAsset;
      readonly gapResolved: boolean;
      readonly notice: string;
    }
> {
  if (!opts.variants || !opts.meta || opts.busy || opts.blocked) {
    return { ok: false, error: null };
  }
  const crop = parseStudioCrop(opts.cropX, opts.cropY);
  const baseDraft = {
    seed: opts.seed,
    id: opts.id.trim(),
    alt: opts.alt.trim(),
    variants: opts.variants,
    meta: opts.meta,
    identityReview: opts.identityReview,
    crop,
    reviewer: opts.reviewer,
  };
  const problem = validateStudioDraftForPublish({
    ...baseDraft,
    existingIds: opts.existingIds,
  });
  if (problem) return { ok: false, error: problem };

  const result = await publishStudioToCatalogue({
    ...baseDraft,
    studioService: opts.studioService,
    catalogueService: opts.catalogueService,
    gapsService: opts.gapsService,
    identityStorage: opts.identityStorage,
    token: opts.token,
  });
  const notice = result.gapResolved
    ? `Published ${result.asset.id} to D1 catalogue and resolved gap.`
    : `Published ${result.asset.id} to D1 catalogue.`;
  return { ok: true, ...result, notice };
}
