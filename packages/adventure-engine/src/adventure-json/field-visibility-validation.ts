import type { ZodIssue } from "zod";
import {
  FIELD_VISIBILITY_COLLECTIONS,
  INHERENTLY_GM_ONLY_FIELDS,
  NON_REDACTABLE_FIELD_VISIBILITY_KEYS,
  REDACTABLE_FIELDS_BY_COLLECTION,
  type FieldVisibilityCollectionName,
} from "./reference-contract";
import type { AdventureJsonV1 } from "./schema";
import type { AdventureJsonValidationError } from "./validator";

const NON_REDACTABLE_KEY_SET: ReadonlySet<string> = new Set(
  NON_REDACTABLE_FIELD_VISIBILITY_KEYS,
);

const ALLOWED_FIELDS_BY_COLLECTION: ReadonlyMap<
  FieldVisibilityCollectionName,
  ReadonlySet<string>
> = new Map(
  FIELD_VISIBILITY_COLLECTIONS.map((collection) => [
    collection,
    new Set<string>(REDACTABLE_FIELDS_BY_COLLECTION[collection]),
  ]),
);

const INHERENTLY_GM_ONLY_BY_COLLECTION: ReadonlyMap<
  FieldVisibilityCollectionName,
  ReadonlySet<string>
> = new Map(
  FIELD_VISIBILITY_COLLECTIONS.map((collection) => [
    collection,
    new Set<string>(INHERENTLY_GM_ONLY_FIELDS[collection] ?? []),
  ]),
);

export function getRawEntityId(
  data: unknown,
  collection: string,
  index: number,
): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const items = (data as Record<string, unknown>)[collection];
  if (!Array.isArray(items)) return undefined;
  const item = items[index];
  if (!item || typeof item !== "object") return undefined;
  const id = (item as Record<string, unknown>).id;
  return typeof id === "string" ? id : undefined;
}

function isFieldVisibilityCollection(
  collection: string,
): collection is FieldVisibilityCollectionName {
  return (FIELD_VISIBILITY_COLLECTIONS as readonly string[]).includes(
    collection,
  );
}

function mapUnrecognizedRecordKeys(
  collection: string,
  index: number,
  keys: readonly string[],
  entityId: string | undefined,
): AdventureJsonValidationError[] | null {
  if (
    (collection !== "secrets" && collection !== "unresolved") ||
    !keys.includes("fieldVisibility")
  ) {
    return null;
  }
  const errors: AdventureJsonValidationError[] = [
    {
      code: "INVALID_FIELD_VISIBILITY",
      message:
        collection === "secrets"
          ? 'Secrets are always "gm-only" and cannot define "fieldVisibility".'
          : 'Unresolved entries cannot define "fieldVisibility".',
      path: `${collection}[${index}].fieldVisibility`,
      ...(entityId ? { entityId } : {}),
    },
  ];
  const otherKeys = keys.filter((key) => key !== "fieldVisibility");
  if (otherKeys.length > 0) {
    errors.push({
      code: "SCHEMA_VALIDATION_ERROR",
      message: `Unrecognized key(s): ${otherKeys.join(", ")}`,
      path: `${collection}[${index}]`,
      ...(entityId ? { entityId } : {}),
    });
  }
  return errors;
}

function mapUnrecognizedFieldVisibilityKeys(
  collection: string,
  index: number,
  keys: readonly string[],
  entityId: string | undefined,
): AdventureJsonValidationError[] {
  return keys.map((key) => ({
    code: "INVALID_FIELD_VISIBILITY",
    message: NON_REDACTABLE_KEY_SET.has(key)
      ? `Field "${key}" on ${collection} is structural and cannot be set in fieldVisibility.`
      : `Unknown field "${key}" in fieldVisibility for ${collection}.`,
    path: `${collection}[${index}].fieldVisibility.${key}`,
    ...(entityId ? { entityId } : {}),
  }));
}

export function mapFieldVisibilityZodIssue(
  issue: ZodIssue,
  pathStr: string | undefined,
  rawData: unknown,
): AdventureJsonValidationError[] | null {
  if (!pathStr) return null;

  const disallowedRecordMatch = pathStr.match(
    /^(secrets|unresolved)\[(\d+)\]$/,
  );
  if (disallowedRecordMatch && issue.code === "unrecognized_keys") {
    const [, collection, indexText] = disallowedRecordMatch;
    const index = Number(indexText);
    return mapUnrecognizedRecordKeys(
      collection!,
      index,
      issue.keys,
      getRawEntityId(rawData, collection!, index),
    );
  }

  const fvMapMatch = pathStr.match(/^([a-z]+)\[(\d+)\]\.fieldVisibility$/);
  if (fvMapMatch) {
    const [, collection, indexText] = fvMapMatch;
    const index = Number(indexText);
    const entityId = getRawEntityId(rawData, collection!, index);
    if (issue.code === "unrecognized_keys") {
      return mapUnrecognizedFieldVisibilityKeys(
        collection!,
        index,
        issue.keys,
        entityId,
      );
    }
    return [
      {
        code: "INVALID_FIELD_VISIBILITY",
        message: `fieldVisibility on ${collection}[${index}] must be an object mapping allowed field names to "player-visible" or "gm-only".`,
        path: pathStr,
        ...(entityId ? { entityId } : {}),
      },
    ];
  }

  const fvEntryMatch = pathStr.match(
    /^([a-z]+)\[(\d+)\]\.fieldVisibility\.(.+)$/,
  );
  if (fvEntryMatch) {
    const [, collection, indexText, field] = fvEntryMatch;
    const index = Number(indexText);
    const entityId = getRawEntityId(rawData, collection!, index);
    const isInherentlyGmOnly =
      isFieldVisibilityCollection(collection!) &&
      Boolean(INHERENTLY_GM_ONLY_BY_COLLECTION.get(collection)?.has(field!));
    return [
      {
        code: "INVALID_FIELD_VISIBILITY",
        message: isInherentlyGmOnly
          ? `Field "${field}" on ${collection} is inherently GM-only and can only be set to "gm-only".`
          : `fieldVisibility.${field} must be "player-visible" or "gm-only".`,
        path: pathStr,
        ...(entityId ? { entityId } : {}),
      },
    ];
  }

  return null;
}

type FieldVisibilityEntryRecord = {
  id: string;
  visibility?: "player-visible" | "gm-only";
  fieldVisibility?: Partial<Record<string, "player-visible" | "gm-only">>;
};

function validateFieldVisibilityEntry(
  collection: FieldVisibilityCollectionName,
  index: number,
  record: FieldVisibilityEntryRecord,
  field: string,
  value: "player-visible" | "gm-only",
  allowedFields: ReadonlySet<string>,
  inherentlyGmOnly: ReadonlySet<string>,
): AdventureJsonValidationError | null {
  const path = `${collection}[${index}].fieldVisibility.${field}`;
  if (NON_REDACTABLE_KEY_SET.has(field) || !allowedFields.has(field)) {
    return {
      code: "INVALID_FIELD_VISIBILITY",
      message: NON_REDACTABLE_KEY_SET.has(field)
        ? `Field "${field}" on ${collection} is structural and cannot be set in fieldVisibility.`
        : `Unknown field "${field}" in fieldVisibility for ${collection}.`,
      path,
      entityId: record.id,
    };
  }
  if (value !== "player-visible") return null;
  if (inherentlyGmOnly.has(field)) {
    return {
      code: "INVALID_FIELD_VISIBILITY",
      message: `Field "${field}" on ${collection} is inherently GM-only and cannot be set to "player-visible".`,
      path,
      entityId: record.id,
    };
  }
  if (record.visibility === "gm-only") {
    return {
      code: "INVALID_FIELD_VISIBILITY",
      message: `Cannot set fieldVisibility.${field} to "player-visible" on a "gm-only" record.`,
      path,
      entityId: record.id,
    };
  }
  return null;
}

export function validatePackageFieldVisibility(
  pkg: AdventureJsonV1,
  errors: AdventureJsonValidationError[],
): void {
  for (const collection of FIELD_VISIBILITY_COLLECTIONS) {
    const allowedFields = ALLOWED_FIELDS_BY_COLLECTION.get(collection)!;
    const inherentlyGmOnly = INHERENTLY_GM_ONLY_BY_COLLECTION.get(collection)!;
    const items = pkg[collection] as FieldVisibilityEntryRecord[];
    items.forEach((record, index) => {
      if (!record.fieldVisibility) return;
      for (const [field, value] of Object.entries(record.fieldVisibility)) {
        if (value === undefined) continue;
        const error = validateFieldVisibilityEntry(
          collection,
          index,
          record,
          field,
          value,
          allowedFields,
          inherentlyGmOnly,
        );
        if (error) errors.push(error);
      }
    });
  }
}
