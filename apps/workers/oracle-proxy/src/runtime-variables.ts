import {
  NAME_LIST_MAX_ITEMS,
  NAME_LIST_MAX_LENGTH,
  validateNameList,
} from "../../../../packages/schema/src/admin-runtime-config";
import type { FeatureFlagEnvironment, KVNamespaceLike } from "./feature-flags";

/**
 * Typed settings an operator can change without a deploy. They share the
 * `FEATURE_FLAGS` KV namespace, under `vars:prod` and `vars:staging`. They are
 * read by the worker only: `/api/flags` never returns them.
 */
export const RUNTIME_VARIABLES = {
  artworkImageModel: {
    type: "choice",
    description: "OpenAI model that draws images in the artwork studio.",
    default: "gpt-image-2",
    // gpt-image-2 shuts down on 2027-02-10; the 2.6 models replace it.
    options: ["gpt-image-2", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
  },
  feedbackHourlyLimit: {
    type: "integer",
    description: "In-app reports one sender may submit per hour.",
    default: 5,
    min: 1,
    max: 50,
  },
  feedbackDailyLimit: {
    type: "integer",
    description: "In-app reports one sender may submit per day.",
    default: 20,
    min: 1,
    max: 200,
  },
  extraAvoidedNames: {
    type: "nameList",
    description:
      "Extra names the generators should avoid (prompt-only, never blocks user names).",
    default: Object.freeze([] as string[]),
    maxItems: NAME_LIST_MAX_ITEMS,
    maxLength: NAME_LIST_MAX_LENGTH,
  },
} as const;

export type RuntimeVariables = {
  artworkImageModel: string;
  feedbackHourlyLimit: number;
  feedbackDailyLimit: number;
  extraAvoidedNames: readonly string[];
};

const DEFAULTS: RuntimeVariables = Object.freeze({
  artworkImageModel: RUNTIME_VARIABLES.artworkImageModel.default,
  feedbackHourlyLimit: RUNTIME_VARIABLES.feedbackHourlyLimit.default,
  feedbackDailyLimit: RUNTIME_VARIABLES.feedbackDailyLimit.default,
  extraAvoidedNames: RUNTIME_VARIABLES.extraAvoidedNames.default,
});

export type SettingRule =
  | { type: "boolean" }
  | { type: "integer"; min: number; max: number }
  | { type: "choice"; options: readonly string[] }
  | { type: "nameList"; maxItems: number; maxLength: number };

export function isAllowedValue(rule: SettingRule, value: unknown): boolean {
  if (rule.type === "boolean") return typeof value === "boolean";
  if (rule.type === "choice") {
    return typeof value === "string" && rule.options.includes(value);
  }
  if (rule.type === "nameList") {
    return validateNameList(value).ok;
  }
  return (
    Number.isInteger(value) &&
    (value as number) >= rule.min &&
    (value as number) <= rule.max
  );
}

/** Keeps known names with allowed values; anything else is dropped. */
export function allowedOverrides(
  rules: Readonly<Record<string, SettingRule>>,
  raw: unknown,
): Record<string, boolean | number | string | string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      ([name, value]) =>
        Object.hasOwn(rules, name) && isAllowedValue(rules[name], value),
    ),
  ) as Record<string, boolean | number | string | string[]>;
}

/** Never throws: an unreadable or invalid value falls back to its default. */
export async function readRuntimeVariables(
  env: { FEATURE_FLAGS?: KVNamespaceLike },
  envName: FeatureFlagEnvironment,
): Promise<RuntimeVariables> {
  try {
    const raw = await env.FEATURE_FLAGS?.get(`vars:${envName}`);
    if (!raw) return DEFAULTS;
    return {
      ...DEFAULTS,
      ...allowedOverrides(RUNTIME_VARIABLES, JSON.parse(raw)),
    };
  } catch {
    return DEFAULTS;
  }
}
