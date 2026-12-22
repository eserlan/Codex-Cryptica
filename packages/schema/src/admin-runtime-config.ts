import { z } from "zod";

/**
 * Operator console contract for runtime feature flags and variables
 * (docs/plans/admin-runtime-config.mini-spec.md). The worker owns the list of
 * settings and sends it with the values, so the page always matches the
 * deployed worker.
 */

export const RUNTIME_CONFIG_ENVIRONMENTS = ["staging", "prod"] as const;
export type RuntimeConfigEnvironment =
  (typeof RUNTIME_CONFIG_ENVIRONMENTS)[number];

export const RUNTIME_CONFIG_KINDS = ["flags", "variables"] as const;
export type RuntimeConfigKind = (typeof RUNTIME_CONFIG_KINDS)[number];

export const RuntimeConfigValueSchema = z.union([
  z.boolean(),
  z.number().int(),
  z.string().max(100),
]);
export type RuntimeConfigValue = z.infer<typeof RuntimeConfigValueSchema>;

const settingBase = {
  kind: z.enum(RUNTIME_CONFIG_KINDS),
  name: z.string().min(1).max(64),
  description: z.string().max(300),
};

export const RuntimeConfigSettingSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...settingBase,
      type: z.literal("boolean"),
      default: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...settingBase,
      type: z.literal("integer"),
      default: z.number().int(),
      min: z.number().int(),
      max: z.number().int(),
    })
    .strict(),
  z
    .object({
      ...settingBase,
      type: z.literal("choice"),
      default: z.string(),
      options: z.array(z.string().max(100)).min(1),
    })
    .strict(),
]);
export type RuntimeConfigSetting = z.infer<typeof RuntimeConfigSettingSchema>;

/** Only values that differ from the code defaults are stored. */
export const RuntimeConfigStateSchema = z
  .object({
    overrides: z.record(z.string(), RuntimeConfigValueSchema),
    updatedAt: z.string().datetime().nullable(),
  })
  .strict();
export type RuntimeConfigState = z.infer<typeof RuntimeConfigStateSchema>;

const EnvironmentStateSchema = z
  .object({
    flags: RuntimeConfigStateSchema,
    variables: RuntimeConfigStateSchema,
  })
  .strict();

export const RuntimeConfigResponseSchema = z
  .object({
    settings: z.array(RuntimeConfigSettingSchema),
    environments: z
      .object({
        staging: EnvironmentStateSchema,
        prod: EnvironmentStateSchema,
      })
      .strict(),
  })
  .strict();
export type RuntimeConfigResponse = z.infer<typeof RuntimeConfigResponseSchema>;

/**
 * Changes one setting; `value: null` returns it to the code default. The
 * caller sends the state it is editing because Workers KV reads can lag a
 * write, so the worker cannot safely merge into what it reads back.
 */
export const RuntimeConfigUpdateSchema = z
  .object({
    value: RuntimeConfigValueSchema.nullable(),
    overrides: RuntimeConfigStateSchema.shape.overrides,
    updatedAt: RuntimeConfigStateSchema.shape.updatedAt,
  })
  .strict();
export type RuntimeConfigUpdate = z.infer<typeof RuntimeConfigUpdateSchema>;

export const RuntimeConfigUpdateResponseSchema =
  RuntimeConfigStateSchema.extend({
    auditFailed: z.literal(true).optional(),
  }).strict();
export type RuntimeConfigUpdateResponse = z.infer<
  typeof RuntimeConfigUpdateResponseSchema
>;
