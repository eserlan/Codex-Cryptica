import {
  capitalisedNameTokens,
  extractRoleCandidateEntries,
  type RoleCandidateEntry,
  type RoleCandidateInput,
} from "./public-generator-cues";
import {
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  normalizeArtworkCue,
} from "./cues";
import {
  combineExplicitLayers,
  extractTokens,
  isExplicitAncestryCue,
  nonEmptyStrings,
  resolveArtworkFacet,
  resolveLayer,
  resolveUserTextDimensionLayer,
  sanitizeRoleCandidates,
  toRawItems,
  toSingleFacet,
} from "./npc-identity-layers";
import {
  ApprovedNpcIdentityHandoffSchema,
  ExtractedNpcIdentitySchema,
  isEligibleNpcIdentityOrigin,
  type ApprovedNpcIdentityHandoff,
  type ArtworkCueLookup,
  type CuratedNpcIdentityFormInput,
  type ExcludedContextReason,
  type ExplicitNpcIdentityInput,
  type ExtractedNpcIdentity,
  type MultiValueIdentityFacet,
  type NpcIdentityExtractorDeps,
  type SingleValueIdentityFacet,
} from "./npc-identity-schema";
import {
  BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY,
  MAX_CULTURAL_HERITAGE_VALUES,
  MAX_HAIR_COLOUR_VALUES,
  MAX_NATIONALITY_VALUES,
  isSupportedIdentityTerm,
  resolveIdentityTerm,
  type CompiledNpcIdentityVocabulary,
  type IdentityDimension,
} from "./npc-identity-vocabulary";

const DEFAULT_ARTWORK_LOOKUP: ArtworkCueLookup = {
  normalizeCue: normalizeArtworkCue,
  isAncestryCue: isNpcAncestryCue,
  isGenericRoleCue: isNpcGenericRoleCue,
  isGenderCue: isNpcGenderCue,
  isAgeCue: isNpcAgeCue,
  isPersonCue: isNpcPersonCue,
};

const CUSTOM_CURATED_FIELDS: ReadonlyArray<
  readonly [
    keyof CuratedNpcIdentityFormInput,
    keyof CuratedNpcIdentityFormInput,
  ]
> = [
  ["isCustomRole", "specificRole"],
  ["isCustomAncestry", "fantasyAncestry"],
  ["isCustomNationality", "nationality"],
  ["isCustomCulturalHeritage", "culturalHeritage"],
];

interface ExtractionContext {
  readonly locationStrings: string[];
  readonly userStrings: string[];
  readonly proseStrings: string[];
  readonly nameStrings: string[];
  readonly hasArtworkTagContext: boolean;
  readonly ignoredFieldReasons: ExcludedContextReason[];
  readonly piiBlocked: ReadonlySet<string>;
  readonly structuredBlocked: ReadonlySet<string>;
  readonly cueBlocked: ReadonlySet<string>;
}

function buildExtractionContext(
  input: ExplicitNpcIdentityInput,
): ExtractionContext {
  const curated = input.curatedForm;
  const customUserInputs = curated
    ? CUSTOM_CURATED_FIELDS.flatMap(([flag, field]) =>
        curated[flag] ? toRawItems(curated[field]) : [],
      )
    : [];
  const locationStrings = nonEmptyStrings(input.upbringingOrLocations);
  const userStrings = [...nonEmptyStrings(input.userText), ...customUserInputs];
  const proseStrings = nonEmptyStrings(input.prose);
  const nameStrings = nonEmptyStrings(input.names);
  const hasArtworkTagContext = (input.artworkTags ?? []).some(
    (tag) => typeof tag === "string" && tag.trim().length > 0,
  );
  const checks: ReadonlyArray<readonly [boolean, ExcludedContextReason]> = [
    [locationStrings.length > 0, "location-or-upbringing"],
    [userStrings.length > 0, "user-text"],
    [proseStrings.length > 0, "prose"],
    [nameStrings.length > 0, "name"],
    [hasArtworkTagContext, "artwork-tags"],
  ];
  const ignoredFieldReasons = checks
    .filter(([present]) => present)
    .map(([, reason]) => reason);

  const piiBlocked = extractTokens([...nameStrings, ...locationStrings]);
  const structuredBlocked = new Set([
    ...extractTokens(userStrings),
    ...piiBlocked,
  ]);
  const cueBlocked = new Set([
    ...structuredBlocked,
    ...extractTokens(
      proseStrings.flatMap((line) => capitalisedNameTokens(line)),
    ),
  ]);

  return {
    locationStrings,
    userStrings,
    proseStrings,
    nameStrings,
    hasArtworkTagContext,
    ignoredFieldReasons,
    piiBlocked,
    structuredBlocked,
    cueBlocked,
  };
}

/**
 * Deterministic, local-only extractor and privacy-safe handoff projector for
 * explicit fictional NPC identity facets (#5959).
 */
export class NpcIdentityExtractor {
  private readonly vocab: CompiledNpcIdentityVocabulary;
  private readonly artwork: ArtworkCueLookup;
  private readonly extractCandidates: (
    input: RoleCandidateInput,
  ) => RoleCandidateEntry[];

  constructor(deps: NpcIdentityExtractorDeps = {}) {
    this.vocab = deps.vocabulary ?? BUNDLED_COMPILED_NPC_IDENTITY_VOCABULARY;
    this.artwork = deps.artworkCueLookup ?? DEFAULT_ARTWORK_LOOKUP;
    this.extractCandidates =
      deps.extractCandidates ?? extractRoleCandidateEntries;
  }

  private resolveIdentityDimension(
    dimension: IdentityDimension,
    curatedRaw: unknown,
    structuredRaw: unknown,
    ctx: ExtractionContext,
    options: { maxValues: number; allowMultiple: boolean },
  ): { facet: MultiValueIdentityFacet; unsupportedCount: number } {
    const resolveDim = (raw: string) =>
      resolveIdentityTerm(dimension, raw, this.vocab);
    const curatedLayer = resolveLayer(
      curatedRaw,
      resolveDim,
      ctx.piiBlocked,
      options,
    );
    const structuredLayer = resolveLayer(
      structuredRaw,
      resolveDim,
      ctx.structuredBlocked,
      options,
    );
    const primary = combineExplicitLayers([curatedLayer, structuredLayer]);
    const unsupportedCount =
      curatedLayer.unsupportedCount + structuredLayer.unsupportedCount;
    if (
      primary.status === "unspecified" &&
      (dimension === "nationality" || dimension === "culturalHeritage")
    ) {
      const userTextLayer = resolveUserTextDimensionLayer(
        ctx.userStrings,
        resolveDim,
        ctx.piiBlocked,
        options.maxValues,
      );
      return {
        facet: combineExplicitLayers([userTextLayer]),
        unsupportedCount,
      };
    }
    return { facet: primary, unsupportedCount };
  }

  private resolveArtworkTriple(
    curatedRaw: unknown,
    structuredRaw: unknown,
    cueInputs: readonly unknown[],
    predicate: (cue: string) => boolean,
    ctx: ExtractionContext,
    cuePredicate: (cue: string) => boolean = predicate,
  ): SingleValueIdentityFacet {
    const resolver = (raw: string) =>
      resolveArtworkFacet(raw, this.artwork, predicate);
    const opts = { maxValues: 1, allowMultiple: false };
    const primary = combineExplicitLayers([
      resolveLayer(curatedRaw, resolver, ctx.piiBlocked, opts),
      resolveLayer(structuredRaw, resolver, ctx.structuredBlocked, opts),
    ]);
    if (primary.status !== "unspecified") return toSingleFacet(primary);
    const cueResolver = (raw: string) =>
      resolveArtworkFacet(raw, this.artwork, cuePredicate);
    return toSingleFacet(
      combineExplicitLayers([
        resolveLayer(cueInputs, cueResolver, ctx.cueBlocked, opts),
      ]),
    );
  }

  private resolveVisualAppearance(
    curated: CuratedNpcIdentityFormInput | undefined,
    structured: ExplicitNpcIdentityInput["structuredOutput"],
    ctx: ExtractionContext,
  ) {
    const complexion = this.resolveIdentityDimension(
      "complexion",
      curated?.visualAppearance?.complexion,
      structured?.visualAppearance?.complexion,
      ctx,
      { maxValues: 1, allowMultiple: false },
    );
    const hairColour = this.resolveIdentityDimension(
      "hairColour",
      curated?.visualAppearance?.hairColour,
      structured?.visualAppearance?.hairColour,
      ctx,
      { maxValues: MAX_HAIR_COLOUR_VALUES, allowMultiple: true },
    );
    const hairTexture = this.resolveIdentityDimension(
      "hairTexture",
      curated?.visualAppearance?.hairTexture,
      structured?.visualAppearance?.hairTexture,
      ctx,
      { maxValues: 1, allowMultiple: false },
    );
    return {
      value: {
        complexion: toSingleFacet(complexion.facet),
        hairColour: hairColour.facet,
        hairTexture: toSingleFacet(hairTexture.facet),
      },
      unsupported: {
        complexion: complexion.unsupportedCount,
        hairColour: hairColour.unsupportedCount,
        hairTexture: hairTexture.unsupportedCount,
      },
    };
  }

  private resolveRoleAndCandidates(
    curated: CuratedNpcIdentityFormInput | undefined,
    structured: ExplicitNpcIdentityInput["structuredOutput"],
    cueInputs: readonly unknown[],
    ctx: ExtractionContext,
  ) {
    const isSpecificRole = (cue: string) =>
      this.artwork.isPersonCue(cue) &&
      !this.artwork.isAncestryCue(cue) &&
      !this.artwork.isGenericRoleCue(cue);
    const curatedRoleRaw = curated?.isCustomRole
      ? undefined
      : curated?.specificRole;
    const specificRole = this.resolveArtworkTriple(
      curatedRoleRaw,
      structured?.specificRole,
      cueInputs,
      isSpecificRole,
      ctx,
    );
    const roleCandidates =
      specificRole.status === "unspecified"
        ? sanitizeRoleCandidates(
            this.extractCandidates({
              curatedRoles: curatedRoleRaw ? toRawItems(curatedRoleRaw) : [],
              roles: structured?.specificRole
                ? toRawItems(structured.specificRole)
                : [],
              blockedNames: [...ctx.nameStrings, ...ctx.locationStrings],
              generatedText: ctx.proseStrings,
              userText: ctx.userStrings,
            }),
          )
        : [];
    return { specificRole, roleCandidates };
  }

  private resolveArtworkFacets(
    curated: CuratedNpcIdentityFormInput | undefined,
    structured: ExplicitNpcIdentityInput["structuredOutput"],
    cueInputs: readonly unknown[],
    ctx: ExtractionContext,
  ) {
    const ancestryInput = curated?.isCustomAncestry
      ? undefined
      : curated?.fantasyAncestry;
    return {
      fantasyAncestry: this.resolveArtworkTriple(
        ancestryInput,
        structured?.fantasyAncestry,
        cueInputs,
        (cue) => isExplicitAncestryCue(cue, this.artwork),
        ctx,
        this.artwork.isAncestryCue,
      ),
      age: this.resolveArtworkTriple(
        curated?.age,
        structured?.age,
        cueInputs,
        this.artwork.isAgeCue,
        ctx,
      ),
      genderPresentation: this.resolveArtworkTriple(
        curated?.genderPresentation,
        structured?.genderPresentation,
        cueInputs,
        this.artwork.isGenderCue,
        ctx,
      ),
    };
  }

  extract(input: ExplicitNpcIdentityInput): ExtractedNpcIdentity | null {
    if (!isEligibleNpcIdentityOrigin(input.origin)) return null;

    const ctx = buildExtractionContext(input);
    const curated = input.curatedForm ?? undefined;
    const structured = input.structuredOutput;
    const nat = this.resolveIdentityDimension(
      "nationality",
      curated?.isCustomNationality ? undefined : curated?.nationality,
      structured?.nationality,
      ctx,
      { maxValues: MAX_NATIONALITY_VALUES, allowMultiple: true },
    );
    const heritage = this.resolveIdentityDimension(
      "culturalHeritage",
      curated?.isCustomCulturalHeritage ? undefined : curated?.culturalHeritage,
      structured?.culturalHeritage,
      ctx,
      { maxValues: MAX_CULTURAL_HERITAGE_VALUES, allowMultiple: true },
    );
    const appearance = this.resolveVisualAppearance(curated, structured, ctx);
    const cueInputs = [...(input.visualCues ?? []), ...(input.labels ?? [])];
    const role = this.resolveRoleAndCandidates(
      curated,
      structured,
      cueInputs,
      ctx,
    );
    const artwork = this.resolveArtworkFacets(
      curated,
      structured,
      cueInputs,
      ctx,
    );

    return ExtractedNpcIdentitySchema.parse({
      schemaVersion: 1,
      origin: input.origin,
      nationality: nat.facet,
      culturalHeritage: heritage.facet,
      visualAppearance: appearance.value,
      ...artwork,
      specificRole: role.specificRole,
      roleCandidates: role.roleCandidates,
      unsupportedCounts: {
        nationality: nat.unsupportedCount,
        culturalHeritage: heritage.unsupportedCount,
        ...appearance.unsupported,
      },
      excludedContext: {
        hasLocationOrUpbringingContext: ctx.locationStrings.length > 0,
        locationContextCount: ctx.locationStrings.length,
        hasUserTextContext: ctx.userStrings.length > 0,
        hasProseContext: ctx.proseStrings.length > 0,
        hasNameContext: ctx.nameStrings.length > 0,
        hasArtworkTagContext: ctx.hasArtworkTagContext,
        ignoredFieldReasons: ctx.ignoredFieldReasons,
      },
    });
  }

  toHandoff(
    extracted: ExtractedNpcIdentity,
  ): ApprovedNpcIdentityHandoff | null {
    const parsed = ExtractedNpcIdentitySchema.safeParse(extracted);
    if (!parsed.success) return null;

    const filterMulti = (
      dimension: IdentityDimension,
      facet: MultiValueIdentityFacet,
      cap: number,
    ): MultiValueIdentityFacet => {
      if (facet.status !== "explicit") return facet;
      const valid = facet.values
        .filter((term) => isSupportedIdentityTerm(dimension, term, this.vocab))
        .slice(0, cap);
      return valid.length > 0
        ? { status: "explicit", values: valid }
        : { status: "unspecified", values: [] };
    };

    const filterSingle = (
      dimension: IdentityDimension,
      facet: SingleValueIdentityFacet,
    ): SingleValueIdentityFacet => {
      if (facet.status !== "explicit" || !facet.value) return facet;
      return isSupportedIdentityTerm(dimension, facet.value, this.vocab)
        ? facet
        : { status: "unspecified", value: null };
    };

    const handoff = ApprovedNpcIdentityHandoffSchema.safeParse({
      protocolVersion: 1,
      origin: parsed.data.origin,
      nationality: filterMulti(
        "nationality",
        parsed.data.nationality,
        MAX_NATIONALITY_VALUES,
      ),
      culturalHeritage: filterMulti(
        "culturalHeritage",
        parsed.data.culturalHeritage,
        MAX_CULTURAL_HERITAGE_VALUES,
      ),
      visualAppearance: {
        complexion: filterSingle(
          "complexion",
          parsed.data.visualAppearance.complexion,
        ),
        hairColour: filterMulti(
          "hairColour",
          parsed.data.visualAppearance.hairColour,
          MAX_HAIR_COLOUR_VALUES,
        ),
        hairTexture: filterSingle(
          "hairTexture",
          parsed.data.visualAppearance.hairTexture,
        ),
      },
      fantasyAncestry: parsed.data.fantasyAncestry,
      age: parsed.data.age,
      genderPresentation: parsed.data.genderPresentation,
      specificRole: parsed.data.specificRole,
      roleCandidates: sanitizeRoleCandidates(parsed.data.roleCandidates),
      hasExcludedLocationContext:
        parsed.data.excludedContext.hasLocationOrUpbringingContext,
    });
    return handoff.success ? handoff.data : null;
  }

  extractHandoff(
    input: ExplicitNpcIdentityInput,
  ): ApprovedNpcIdentityHandoff | null {
    const extracted = this.extract(input);
    return extracted ? this.toHandoff(extracted) : null;
  }
}

const defaultExtractor = new NpcIdentityExtractor();

/** Convenience helper using the default bundled identity extractor. */
export function extractExplicitNpcIdentity(
  input: ExplicitNpcIdentityInput,
  deps?: NpcIdentityExtractorDeps,
): ExtractedNpcIdentity | null {
  return deps
    ? new NpcIdentityExtractor(deps).extract(input)
    : defaultExtractor.extract(input);
}

/** Projects an extracted NPC identity into the #5960 privacy-safe handoff payload. */
export function projectApprovedNpcIdentityHandoff(
  extracted: ExtractedNpcIdentity,
  deps?: NpcIdentityExtractorDeps,
): ApprovedNpcIdentityHandoff | null {
  return deps
    ? new NpcIdentityExtractor(deps).toHandoff(extracted)
    : defaultExtractor.toHandoff(extracted);
}
