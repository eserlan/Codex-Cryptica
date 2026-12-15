import { z } from "zod";
import type {
  RoleCandidateEntry,
  RoleCandidateInput,
} from "./public-generator-cues";
import type { CompiledNpcIdentityVocabulary } from "./npc-identity-vocabulary";

export const ELIGIBLE_NPC_IDENTITY_ORIGINS = [
  "public-npc",
  "public-dnd-npc",
  "public-bbeg",
  "public-one-shot",
  "public-business",
] as const;
export type EligibleNpcIdentityOrigin =
  (typeof ELIGIBLE_NPC_IDENTITY_ORIGINS)[number];

export const EXCLUDED_NPC_IDENTITY_ORIGINS = [
  "excluded-public",
  "in-app-campaign",
  "vault-entity",
  "solo-adventure",
] as const;
export type ExcludedNpcIdentityOrigin =
  (typeof EXCLUDED_NPC_IDENTITY_ORIGINS)[number];

export type NpcIdentityOrigin =
  | EligibleNpcIdentityOrigin
  | ExcludedNpcIdentityOrigin;

export function isEligibleNpcIdentityOrigin(
  origin: unknown,
): origin is EligibleNpcIdentityOrigin {
  return (
    typeof origin === "string" &&
    (ELIGIBLE_NPC_IDENTITY_ORIGINS as readonly string[]).includes(origin)
  );
}

export const IDENTITY_FACET_RESOLUTIONS = [
  "explicit",
  "unspecified",
  "ambiguous",
  "contradictory",
] as const;
export type IdentityFacetResolution =
  (typeof IDENTITY_FACET_RESOLUTIONS)[number];

export const MultiValueIdentityFacetSchema = z
  .strictObject({
    status: z.enum(IDENTITY_FACET_RESOLUTIONS),
    values: z.array(z.string().min(1).max(32)).max(3),
  })
  .superRefine((facet, ctx) => {
    if (facet.status === "explicit" && facet.values.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Explicit multi-value facet requires at least one value",
      });
    }
    if (facet.status !== "explicit" && facet.values.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Facet with status "${facet.status}" must have empty values`,
      });
    }
  });
export type MultiValueIdentityFacet = z.infer<
  typeof MultiValueIdentityFacetSchema
>;

export const SingleValueIdentityFacetSchema = z
  .strictObject({
    status: z.enum(IDENTITY_FACET_RESOLUTIONS),
    value: z.string().min(1).max(32).nullable(),
  })
  .superRefine((facet, ctx) => {
    if (facet.status === "explicit" && facet.value === null) {
      ctx.addIssue({
        code: "custom",
        message: "Explicit single-value facet requires a non-null value",
      });
    }
    if (facet.status !== "explicit" && facet.value !== null) {
      ctx.addIssue({
        code: "custom",
        message: `Facet with status "${facet.status}" must have null value`,
      });
    }
  });
export type SingleValueIdentityFacet = z.infer<
  typeof SingleValueIdentityFacetSchema
>;

export const VisualAppearanceSchema = z.strictObject({
  complexion: SingleValueIdentityFacetSchema,
  hairColour: MultiValueIdentityFacetSchema,
  hairTexture: SingleValueIdentityFacetSchema,
});
export type VisualAppearance = z.infer<typeof VisualAppearanceSchema>;

const RoleCandidateSchema = z.strictObject({
  word: z.string().min(3).max(24),
  source: z.literal("role"),
});

export const ExcludedContextReasonSchema = z.enum([
  "location-or-upbringing",
  "user-text",
  "prose",
  "name",
  "artwork-tags",
]);
export type ExcludedContextReason = z.infer<typeof ExcludedContextReasonSchema>;

export const ExtractedNpcIdentitySchema = z.strictObject({
  schemaVersion: z.literal(1),
  origin: z.enum(ELIGIBLE_NPC_IDENTITY_ORIGINS),
  nationality: MultiValueIdentityFacetSchema,
  culturalHeritage: MultiValueIdentityFacetSchema,
  visualAppearance: VisualAppearanceSchema,
  fantasyAncestry: SingleValueIdentityFacetSchema,
  age: SingleValueIdentityFacetSchema,
  genderPresentation: SingleValueIdentityFacetSchema,
  specificRole: SingleValueIdentityFacetSchema,
  roleCandidates: z.array(RoleCandidateSchema).max(4),
  unsupportedCounts: z.strictObject({
    nationality: z.number().int().nonnegative(),
    culturalHeritage: z.number().int().nonnegative(),
    complexion: z.number().int().nonnegative(),
    hairColour: z.number().int().nonnegative(),
    hairTexture: z.number().int().nonnegative(),
  }),
  excludedContext: z.strictObject({
    hasLocationOrUpbringingContext: z.boolean(),
    locationContextCount: z.number().int().nonnegative(),
    hasUserTextContext: z.boolean(),
    hasProseContext: z.boolean(),
    hasNameContext: z.boolean(),
    hasArtworkTagContext: z.boolean(),
    ignoredFieldReasons: z.array(ExcludedContextReasonSchema),
  }),
});
export type ExtractedNpcIdentity = z.infer<typeof ExtractedNpcIdentitySchema>;

export const ApprovedNpcIdentityHandoffSchema = z.strictObject({
  protocolVersion: z.literal(1),
  origin: z.enum(ELIGIBLE_NPC_IDENTITY_ORIGINS),
  nationality: MultiValueIdentityFacetSchema,
  culturalHeritage: MultiValueIdentityFacetSchema,
  visualAppearance: VisualAppearanceSchema,
  fantasyAncestry: SingleValueIdentityFacetSchema,
  age: SingleValueIdentityFacetSchema,
  genderPresentation: SingleValueIdentityFacetSchema,
  specificRole: SingleValueIdentityFacetSchema,
  roleCandidates: z.array(RoleCandidateSchema).max(4),
  hasExcludedLocationContext: z.boolean(),
});
export type ApprovedNpcIdentityHandoff = z.infer<
  typeof ApprovedNpcIdentityHandoffSchema
>;

export interface ExplicitVisualAppearanceInput {
  readonly complexion?: unknown;
  readonly hairColour?: unknown;
  readonly hairTexture?: unknown;
}

export interface ExplicitIdentityFieldsInput {
  readonly nationality?: unknown;
  readonly culturalHeritage?: unknown;
  readonly visualAppearance?: ExplicitVisualAppearanceInput | null;
  readonly fantasyAncestry?: unknown;
  readonly age?: unknown;
  readonly genderPresentation?: unknown;
  readonly specificRole?: unknown;
}

export interface CuratedNpcIdentityFormInput extends ExplicitIdentityFieldsInput {
  readonly isCustomRole?: boolean;
  readonly isCustomAncestry?: boolean;
  readonly isCustomNationality?: boolean;
  readonly isCustomCulturalHeritage?: boolean;
}

export interface ExplicitNpcIdentityInput {
  readonly origin: NpcIdentityOrigin;
  readonly curatedForm?: CuratedNpcIdentityFormInput | null;
  readonly structuredOutput?: ExplicitIdentityFieldsInput | null;
  readonly visualCues?: readonly unknown[];
  readonly labels?: readonly unknown[];
  readonly names?: readonly unknown[];
  readonly upbringingOrLocations?: readonly unknown[];
  readonly userText?: readonly unknown[];
  readonly prose?: readonly unknown[];
  readonly artworkTags?: readonly unknown[];
}

export interface ArtworkCueLookup {
  readonly normalizeCue: (raw: string) => string | undefined;
  readonly isAncestryCue: (cue: string) => boolean;
  readonly isGenericRoleCue: (cue: string) => boolean;
  readonly isGenderCue: (cue: string) => boolean;
  readonly isAgeCue: (cue: string) => boolean;
  readonly isPersonCue: (cue: string) => boolean;
}

export interface NpcIdentityExtractorDeps {
  readonly vocabulary?: CompiledNpcIdentityVocabulary;
  readonly artworkCueLookup?: ArtworkCueLookup;
  readonly extractCandidates?: (
    input: RoleCandidateInput,
  ) => RoleCandidateEntry[];
}
