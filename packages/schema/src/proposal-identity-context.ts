import { z } from "zod";

export const PROPOSAL_IDENTITY_REQUIREMENTS = [
  "requested",
  "optional",
  "unknown",
] as const;
export type ProposalIdentityRequirement =
  (typeof PROPOSAL_IDENTITY_REQUIREMENTS)[number];

export const PROPOSAL_IDENTITY_VARIANT_MODES = [
  "requested-identity",
  "representative-diversity",
  "legacy-unknown",
] as const;
export type ProposalIdentityVariantMode =
  (typeof PROPOSAL_IDENTITY_VARIANT_MODES)[number];

export const PROPOSAL_IDENTITY_FACET_STATUSES = [
  "explicit",
  "unspecified",
  "ambiguous",
  "contradictory",
  "historical-unknown",
] as const;
export type ProposalIdentityFacetStatus =
  (typeof PROPOSAL_IDENTITY_FACET_STATUSES)[number];

const identityCue = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64);

export const ProposalIdentityFacetListSchema = z
  .object({
    requirement: z.enum(PROPOSAL_IDENTITY_REQUIREMENTS),
    values: z.array(identityCue).max(3).readonly(),
    status: z.enum(PROPOSAL_IDENTITY_FACET_STATUSES),
  })
  .strict()
  .superRefine((facet, ctx) => {
    if (facet.requirement === "requested") {
      if (facet.status !== "explicit" || facet.values.length === 0) {
        ctx.addIssue({
          code: "custom",
          message:
            'Requested facet requires status "explicit" and at least one value',
        });
      }
      return;
    }
    if (facet.status === "explicit" && facet.values.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Explicit facet requires at least one value",
      });
    }
    if (facet.status !== "explicit" && facet.values.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `Facet with status "${facet.status}" must have empty values`,
      });
    }
  });

export const ProposalIdentityFacetSingleSchema = z
  .object({
    requirement: z.enum(PROPOSAL_IDENTITY_REQUIREMENTS),
    value: identityCue.nullable(),
    status: z.enum(PROPOSAL_IDENTITY_FACET_STATUSES),
  })
  .strict()
  .superRefine((facet, ctx) => {
    if (facet.requirement === "requested") {
      if (facet.status !== "explicit" || facet.value === null) {
        ctx.addIssue({
          code: "custom",
          message:
            'Requested facet requires status "explicit" and a non-null value',
        });
      }
      return;
    }
    if (facet.status === "explicit" && facet.value === null) {
      ctx.addIssue({
        code: "custom",
        message: "Explicit facet requires a non-null value",
      });
    }
    if (facet.status !== "explicit" && facet.value !== null) {
      ctx.addIssue({
        code: "custom",
        message: `Facet with status "${facet.status}" must have null value`,
      });
    }
  });

export const ProposalIdentityAppearanceHintSchema = z
  .object({
    facet: z.enum(["complexion", "hairColour", "hairTexture"]),
    value: identityCue,
  })
  .strict();

/** Shared identity-context envelope builder reused by both proposal transport and compact catalogue provenance. */
export function createIdentityContextEnvelopeSchema<
  TFacets extends z.ZodRawShape,
>(facetsShape: TFacets) {
  return z
    .object({
      version: z.literal(1),
      variantMode: z.enum(PROPOSAL_IDENTITY_VARIANT_MODES),
      signalOrigin: z.enum(["public-generator", "unknown"]),
      representativeVariantSuggested: z.boolean(),
      nonDeterministicContext: z.literal(true),
      facets: z.object(facetsShape).strict(),
      representativeAppearanceHints: z
        .array(ProposalIdentityAppearanceHintSchema)
        .max(3)
        .readonly()
        .optional(),
    })
    .strict();
}

export const ProposalIdentityContextSchema =
  createIdentityContextEnvelopeSchema({
    nationality: ProposalIdentityFacetListSchema,
    culturalHeritage: ProposalIdentityFacetListSchema,
    complexion: ProposalIdentityFacetSingleSchema,
    hairColour: ProposalIdentityFacetListSchema,
    hairTexture: ProposalIdentityFacetSingleSchema,
  });

export type ProposalIdentityContextData = z.infer<
  typeof ProposalIdentityContextSchema
>;
