import {
  isRecordFieldGmOnly,
  REDACTABLE_FIELDS_BY_COLLECTION,
  type AdventureJsonUnresolved,
  type Visibility,
} from "@codex/adventure-engine";

type RedactableFieldKey =
  (typeof REDACTABLE_FIELDS_BY_COLLECTION)[keyof typeof REDACTABLE_FIELDS_BY_COLLECTION][number];

const FIELD_VISIBILITY_LABELS: Readonly<Record<RedactableFieldKey, string>> = {
  name: "Name",
  title: "Title",
  kind: "Kind",
  summary: "Summary",
  description: "Description",
  aliases: "Aliases",
  labels: "Labels",
  parentLocationId: "Parent location",
  connections: "Connections",
  role: "Role",
  motivation: "Motivation",
  disposition: "Disposition",
  factionId: "Faction",
  locationId: "Location",
  goals: "Goals",
  dispositionTowardsParty: "Disposition towards party",
  readAloud: "Read-aloud text",
  body: "Body",
  conditions: "Conditions",
  branches: "Branches",
  optional: "Optional",
  sceneId: "Scene",
  actorIds: "Actors",
  alternativeSolutions: "Alternative solutions",
  text: "Text",
  reveals: "Reveals",
  leadTargetId: "Lead target",
  placedLocationId: "Placed location",
  placedActorId: "Placed actor",
  placedSceneId: "Placed scene",
  alternativeSourceId: "Alternative source",
  truth: "Truth",
  sourceActorId: "Source actor",
  sourceLocationId: "Source location",
  targetEntityId: "Target entity",
  actorId: "Actor",
};

export function formatFieldVisibilityLabel(field: string): string {
  if (Object.prototype.hasOwnProperty.call(FIELD_VISIBILITY_LABELS, field)) {
    return FIELD_VISIBILITY_LABELS[field as RedactableFieldKey];
  }
  return field
    .replace(/(?:Ids|Id)$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^[a-z]/, (char) => char.toUpperCase());
}

export type FieldVisibilityRecord = {
  visibility?: Visibility;
  fieldVisibility?: Record<string, Visibility | undefined>;
};

export function countUnresolvedByEntityId(
  unresolved: readonly AdventureJsonUnresolved[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of unresolved) {
    if (item.relatedEntityId) {
      map.set(item.relatedEntityId, (map.get(item.relatedEntityId) ?? 0) + 1);
    }
  }
  return map;
}

export function snippetTitle(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (!trimmed) return fallback;
  return trimmed.length > 72 ? `${trimmed.slice(0, 72).trimEnd()}…` : trimmed;
}

export function gmOnlyFieldsOf(record: FieldVisibilityRecord): string[] {
  if (!record.fieldVisibility) return [];
  return Object.entries(record.fieldVisibility)
    .filter(([, value]) => value === "gm-only")
    .map(([key]) => key);
}

export function hasFieldGmBadge(
  record: FieldVisibilityRecord,
  field: string,
): boolean {
  return record.visibility !== "gm-only" && isRecordFieldGmOnly(record, field);
}

export function extraGmOnlyFields(
  record: FieldVisibilityRecord,
  displayedFields: readonly string[],
): string[] {
  if (record.visibility === "gm-only") return [];
  const displayed = new Set(displayedFields);
  return gmOnlyFieldsOf(record).filter((field) => !displayed.has(field));
}

export function stripPlayerVisibleFieldOverrides<
  T extends { fieldVisibility?: Record<string, Visibility | undefined> },
>(record: T): T {
  if (!record.fieldVisibility) return record;
  const kept = Object.fromEntries(
    Object.entries(record.fieldVisibility).filter(
      ([, value]) => value === "gm-only",
    ),
  );
  if (Object.keys(kept).length === 0) {
    const { fieldVisibility: _removed, ...rest } = record;
    return rest as T;
  }
  return { ...record, fieldVisibility: kept };
}
