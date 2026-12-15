import {
  AdminNpcVisualIdentityMetaSchema,
  AdminNpcVisualIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  ProposalIdentityFacetListSchema,
  ProposalIdentityFacetSingleSchema,
  createIdentityContextEnvelopeSchema,
  type AdminNpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentitySource,
  type ProposalIdentityContextData,
} from "schema";
import { z } from "zod";

export {
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  NPC_VISUAL_IDENTITY_SUPPORTED_PROMPT_VERSIONS,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentityPromptVersion,
  type NpcVisualIdentitySource,
};

export const INTENDED_IDENTITY_MAX_BYTES = 600;
export const REVIEWED_IDENTITY_MAX_BYTES = 600;

const compositionCue = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);

export const IntendedPortraitCompositionSchema = z
  .object({
    pose: compositionCue.optional(),
    framing: compositionCue.optional(),
    cameraAngle: compositionCue.optional(),
    expression: compositionCue.optional(),
    age: compositionCue.optional(),
    physique: compositionCue.optional(),
    genderPresentation: compositionCue.optional(),
    lightingMood: compositionCue.optional(),
  })
  .strict();
export type IntendedPortraitComposition = z.infer<
  typeof IntendedPortraitCompositionSchema
>;

export const REVIEWED_IDENTITY_STATES = [
  "approved",
  "adjusted",
  "unverified",
] as const;
export type ReviewedIdentityState = (typeof REVIEWED_IDENTITY_STATES)[number];

export const NpcVisualIdentitySchema = AdminNpcVisualIdentitySchema;
export type NpcVisualIdentity = AdminNpcVisualIdentity;

export const NpcVisualIdentityProvenanceSchema = z
  .object({
    ...AdminNpcVisualIdentityMetaSchema.shape,
    identity: NpcVisualIdentitySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.source === "llm") {
      if (!value.identity) {
        ctx.addIssue({
          code: "custom",
          message: "LLM visual identity provenance requires identity",
        });
      }
      if (!value.model) {
        ctx.addIssue({
          code: "custom",
          message: "LLM visual identity provenance requires model",
        });
      }
      if (value.fallbackReason !== undefined) {
        ctx.addIssue({
          code: "custom",
          message:
            "LLM visual identity provenance cannot include fallbackReason",
        });
      }
      return;
    }
    if (value.identity !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Fallback visual identity provenance must omit identity",
      });
    }
    if (!value.fallbackReason) {
      ctx.addIssue({
        code: "custom",
        message: "Fallback visual identity provenance requires fallbackReason",
      });
    }
  });

export type NpcVisualIdentityProvenance = z.infer<
  typeof NpcVisualIdentityProvenanceSchema
>;

export const IntendedPortraitIdentitySchema =
  createIdentityContextEnvelopeSchema({
    nationality: ProposalIdentityFacetListSchema.optional(),
    culturalHeritage: ProposalIdentityFacetListSchema.optional(),
    complexion: ProposalIdentityFacetSingleSchema.optional(),
    hairColour: ProposalIdentityFacetListSchema.optional(),
    hairTexture: ProposalIdentityFacetSingleSchema.optional(),
  }).superRefine((value, ctx) => {
    if (
      new TextEncoder().encode(JSON.stringify(value)).length >
      INTENDED_IDENTITY_MAX_BYTES
    ) {
      ctx.addIssue({
        code: "custom",
        message: `Intended identity exceeds ${INTENDED_IDENTITY_MAX_BYTES}-byte JSON budget`,
      });
    }
  });

export type IntendedPortraitIdentity = z.infer<
  typeof IntendedPortraitIdentitySchema
>;

/** Compacts a `ProposalIdentityContext` for catalogue storage by omitting trivial unspecified facets. */
export function toIntendedPortraitIdentity(
  context: ProposalIdentityContextData | undefined,
): IntendedPortraitIdentity | undefined {
  if (!context) return undefined;
  const keepFacet = (facet: { requirement: string; status: string }) =>
    !(facet.requirement === "unknown" && facet.status === "unspecified");

  const facets: IntendedPortraitIdentity["facets"] = {
    ...(keepFacet(context.facets.nationality)
      ? {
          nationality: {
            requirement: context.facets.nationality.requirement,
            status: context.facets.nationality.status,
            values: [...context.facets.nationality.values],
          },
        }
      : {}),
    ...(keepFacet(context.facets.culturalHeritage)
      ? {
          culturalHeritage: {
            requirement: context.facets.culturalHeritage.requirement,
            status: context.facets.culturalHeritage.status,
            values: [...context.facets.culturalHeritage.values],
          },
        }
      : {}),
    ...(keepFacet(context.facets.complexion)
      ? {
          complexion: {
            requirement: context.facets.complexion.requirement,
            status: context.facets.complexion.status,
            value: context.facets.complexion.value,
          },
        }
      : {}),
    ...(keepFacet(context.facets.hairColour)
      ? {
          hairColour: {
            requirement: context.facets.hairColour.requirement,
            status: context.facets.hairColour.status,
            values: [...context.facets.hairColour.values],
          },
        }
      : {}),
    ...(keepFacet(context.facets.hairTexture)
      ? {
          hairTexture: {
            requirement: context.facets.hairTexture.requirement,
            status: context.facets.hairTexture.status,
            value: context.facets.hairTexture.value,
          },
        }
      : {}),
  };

  return IntendedPortraitIdentitySchema.parse({
    version: context.version,
    variantMode: context.variantMode,
    signalOrigin: context.signalOrigin,
    representativeVariantSuggested: context.representativeVariantSuggested,
    nonDeterministicContext: context.nonDeterministicContext,
    facets,
    ...(context.representativeAppearanceHints?.length
      ? {
          representativeAppearanceHints:
            context.representativeAppearanceHints.map((hint) => ({ ...hint })),
        }
      : {}),
  });
}

const visibleFeatureField = z.string().trim().min(1).max(60).optional();

export const ReviewedIdentityVisibleFeaturesSchema = z
  .object({
    apparentAge: visibleFeatureField,
    presentation: visibleFeatureField,
    complexion: visibleFeatureField,
    hairColour: visibleFeatureField,
    hairTexture: visibleFeatureField,
  })
  .strict();
export type ReviewedIdentityVisibleFeatures = z.infer<
  typeof ReviewedIdentityVisibleFeaturesSchema
>;

export const ReviewedPortraitIdentitySchema = z
  .object({
    schemaVersion: z.literal(1),
    reviewState: z.enum(REVIEWED_IDENTITY_STATES),
    visibleFeatures: ReviewedIdentityVisibleFeaturesSchema,
    notes: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      new TextEncoder().encode(JSON.stringify(value)).length >
      REVIEWED_IDENTITY_MAX_BYTES
    ) {
      ctx.addIssue({
        code: "custom",
        message: `Identity review exceeds ${REVIEWED_IDENTITY_MAX_BYTES}-byte JSON budget`,
      });
    }
  });

export type ReviewedPortraitIdentity = z.infer<
  typeof ReviewedPortraitIdentitySchema
>;
