import {
  AdminNpcVisualIdentityMetaSchema,
  AdminNpcVisualIdentitySchema,
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  type AdminNpcVisualIdentity,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentitySource,
} from "schema";
import { z } from "zod";

export {
  NPC_VISUAL_IDENTITY_FALLBACK_REASONS,
  NPC_VISUAL_IDENTITY_MAX_BYTES,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  NPC_VISUAL_IDENTITY_SOURCES,
  type NpcVisualIdentityFallbackReason,
  type NpcVisualIdentitySource,
};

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
