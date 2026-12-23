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

export const NAME_LIST_MAX_ITEMS = 40;
export const NAME_LIST_MAX_LENGTH = 40;
export const NAME_LIST_ITEM_PATTERN = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/;

export const NameListValueSchema = z
  .array(
    z.string().min(1).max(NAME_LIST_MAX_LENGTH).regex(NAME_LIST_ITEM_PATTERN),
  )
  .max(NAME_LIST_MAX_ITEMS)
  .superRefine((names, ctx) => {
    const seen = new Set<string>();
    names.forEach((name, index) => {
      const key = name.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index],
          message: `Duplicate name: ${name}`,
        });
        return;
      }
      seen.add(key);
    });
  });

export type NameListValidationResult =
  | { ok: true; value: string[] }
  | { ok: false; message: string };

/**
 * Validates a `nameList` runtime variable value, returning either a clean
 * copy or a clear operator-facing rejection message.
 */
export function validateNameList(value: unknown): NameListValidationResult {
  if (!Array.isArray(value)) {
    return { ok: false, message: "Names must be sent as a list." };
  }
  if (value.length > NAME_LIST_MAX_ITEMS) {
    return {
      ok: false,
      message: `At most ${NAME_LIST_MAX_ITEMS} names are allowed.`,
    };
  }
  const seen = new Set<string>();
  const validated: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      return { ok: false, message: "Each name must be text." };
    }
    if (item.length === 0 || !item.trim()) {
      return { ok: false, message: "Names cannot be blank." };
    }
    if (item.length > NAME_LIST_MAX_LENGTH) {
      return {
        ok: false,
        message: `Each name must be at most ${NAME_LIST_MAX_LENGTH} characters.`,
      };
    }
    if (!NAME_LIST_ITEM_PATTERN.test(item)) {
      return {
        ok: false,
        message:
          "Names may only use ASCII letters with single spaces, hyphens, or apostrophes between words.",
      };
    }
    const key = item.toLowerCase();
    if (seen.has(key)) {
      return { ok: false, message: `Duplicate name: ${item}.` };
    }
    seen.add(key);
    validated.push(item);
  }
  return { ok: true, value: validated };
}

export const RuntimeConfigValueSchema = z.union([
  z.boolean(),
  z.number().int(),
  z.string().max(100),
  NameListValueSchema,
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
  z
    .object({
      ...settingBase,
      type: z.literal("nameList"),
      default: NameListValueSchema,
      maxItems: z.number().int().min(1),
      maxLength: z.number().int().min(1),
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
