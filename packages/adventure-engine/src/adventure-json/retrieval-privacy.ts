import { createBoundaryMatcher, isFreeTextMatchableId } from "./term-matcher";
import {
  ADVENTURE_JSON_REFERENCES,
  FIELD_VISIBILITY_COLLECTIONS,
  type FieldVisibilityCollectionName,
} from "./reference-contract";
import type { AdventureJsonV1 } from "./schema";
import type { PackageProgress } from "../types";

export interface AdventureJsonRevelationScope {
  readonly revealedReadAloudSceneIds?: ReadonlySet<string>;
  readonly revealedEndingIds?: ReadonlySet<string>;
}

const REACHED_SCENE_STATUSES = new Set(["active", "resolved", "altered"]);

/** Derives authorised package revelation solely from committed engine progress. */
export function authorisedPackageRevelationScope(
  progress?: PackageProgress,
): AdventureJsonRevelationScope {
  const revealedReadAloudSceneIds = new Set<string>();
  if (progress?.sceneId) {
    revealedReadAloudSceneIds.add(progress.sceneId);
  }
  for (const record of progress?.records ?? []) {
    if (record.kind === "scene" && REACHED_SCENE_STATUSES.has(record.status)) {
      revealedReadAloudSceneIds.add(record.id);
    }
  }
  const revealedEndingIds = new Set<string>(progress?.reachedEndingIds ?? []);
  return { revealedReadAloudSceneIds, revealedEndingIds };
}

function adventureJsonRecords(pkg: AdventureJsonV1) {
  return [
    ...pkg.locations,
    ...pkg.actors,
    ...pkg.factions,
    ...pkg.scenes,
    ...pkg.encounters,
    ...pkg.clues,
    ...pkg.rumours,
    ...pkg.items,
    ...pkg.secrets,
  ];
}

export function adventureJsonRecordIds(pkg: AdventureJsonV1): string[] {
  return adventureJsonRecords(pkg).map((record) => record.id);
}

export function adventureJsonHiddenRecordIds(pkg: AdventureJsonV1): string[] {
  return adventureJsonRecords(pkg)
    .filter((record) => record.visibility !== "player-visible")
    .map((record) => record.id);
}

export function adventureJsonPlayerVisibleRecordIds(
  pkg: AdventureJsonV1,
): string[] {
  return adventureJsonRecords(pkg)
    .filter((record) => record.visibility === "player-visible")
    .map((record) => record.id);
}

export function adventureJsonNonSecretRecordIds(
  pkg: AdventureJsonV1,
): string[] {
  return [
    ...pkg.locations,
    ...pkg.actors,
    ...pkg.factions,
    ...pkg.scenes,
    ...pkg.encounters,
    ...pkg.clues,
    ...pkg.rumours,
    ...pkg.items,
  ].map((record) => record.id);
}

const GM_ONLY_TEXT_KEYS = [
  "name",
  "title",
  "summary",
  "description",
  "text",
  "body",
  "readAloud",
  "conditions",
] as const;

function appendTextValues(out: Set<string>, value: unknown): void {
  if (typeof value === "string") {
    if (value.length > 0) out.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && item.length > 0) out.add(item);
    }
  }
}

function appendAlternativeSolutionText(out: Set<string>, value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const solution of value) {
    if (!solution || typeof solution !== "object") continue;
    const { method, description } = solution as Record<string, unknown>;
    appendTextValues(out, method);
    appendTextValues(out, description);
  }
}

function appendConnectionText(out: Set<string>, value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const connection of value) {
    if (!connection || typeof connection !== "object") continue;
    const { description, travelConditions } = connection as Record<
      string,
      unknown
    >;
    appendTextValues(out, description);
    appendTextValues(out, travelConditions);
  }
}

function appendBranchText(out: Set<string>, value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const branch of value) {
    if (!branch || typeof branch !== "object") continue;
    const { description, condition } = branch as Record<string, unknown>;
    appendTextValues(out, description);
    appendTextValues(out, condition);
  }
}

const GM_FIELD_TEXT_KEYS = new Set<string>([
  ...GM_ONLY_TEXT_KEYS,
  "role",
  "motivation",
  "disposition",
  "dispositionTowardsParty",
  "goals",
  "aliases",
  "labels",
]);

const STRUCTURED_FIELD_EXTRACTORS: ReadonlyMap<
  string,
  (out: Set<string>, value: unknown) => void
> = new Map([
  ["alternativeSolutions", appendAlternativeSolutionText],
  ["connections", appendConnectionText],
  ["branches", appendBranchText],
]);

function collectFieldVisibilityText(
  out: Set<string>,
  record: Record<string, unknown>,
  allowReadAloud: boolean,
  skipFields?: ReadonlySet<string>,
): void {
  const fv = record.fieldVisibility;
  if (!fv || typeof fv !== "object") return;
  for (const [field, visibility] of Object.entries(
    fv as Record<string, unknown>,
  )) {
    if (visibility !== "gm-only") continue;
    if (field === "readAloud" && allowReadAloud) continue;
    if (skipFields?.has(field)) continue;
    const extract = STRUCTURED_FIELD_EXTRACTORS.get(field);
    if (extract) extract(out, record[field]);
    else if (GM_FIELD_TEXT_KEYS.has(field))
      appendTextValues(out, record[field]);
  }
}

function collectGmRecordText(
  out: Set<string>,
  record: ReturnType<typeof adventureJsonRecords>[number],
  allowReadAloud: boolean,
): void {
  const fields = record as Record<string, unknown>;
  for (const key of GM_ONLY_TEXT_KEYS) {
    if (key === "readAloud" && allowReadAloud) continue;
    appendTextValues(out, fields[key]);
  }
  appendAlternativeSolutionText(out, fields.alternativeSolutions);
  collectFieldVisibilityText(out, fields, allowReadAloud);
  appendTextValues(out, record.sourceRef?.textQuote);
}

const FIELD_VISIBILITY_COLLECTION_SET = new Set<string>(
  FIELD_VISIBILITY_COLLECTIONS,
);

const FIELD_VISIBILITY_REFERENCE_PATHS: ReadonlyMap<
  FieldVisibilityCollectionName,
  readonly (readonly string[])[]
> = (() => {
  const grouped = new Map<
    FieldVisibilityCollectionName,
    Array<readonly string[]>
  >();
  for (const ref of ADVENTURE_JSON_REFERENCES) {
    if (!FIELD_VISIBILITY_COLLECTION_SET.has(ref.source)) continue;
    const collection = ref.source as FieldVisibilityCollectionName;
    const list = grouped.get(collection) ?? [];
    list.push(ref.segments);
    grouped.set(collection, list);
  }
  return grouped;
})();

function appendReferenceSegmentIds(
  out: Set<string>,
  record: Record<string, unknown>,
  segments: readonly string[],
): void {
  const value = record[segments[0]!];
  if (segments.length === 3) {
    if (!Array.isArray(value)) return;
    const targetKey = segments[2]!;
    for (const item of value) {
      if (item && typeof item === "object") {
        appendTextValues(out, (item as Record<string, unknown>)[targetKey]);
      }
    }
    return;
  }
  appendTextValues(out, value);
}

/** Collects target IDs from reference fields marked `"gm-only"` in `fieldVisibility`. */
export function adventureJsonGmOnlyReferenceIds(
  pkg: AdventureJsonV1,
): string[] {
  const out = new Set<string>();
  for (const collection of FIELD_VISIBILITY_COLLECTIONS) {
    const refs = FIELD_VISIBILITY_REFERENCE_PATHS.get(collection);
    if (!refs) continue;
    for (const record of pkg[collection] as readonly Record<
      string,
      unknown
    >[]) {
      const fv = record.fieldVisibility as Record<string, unknown> | undefined;
      if (!fv) continue;
      for (const segments of refs) {
        if (fv[segments[0]!] === "gm-only") {
          appendReferenceSegmentIds(out, record, segments);
        }
      }
    }
  }
  return [...out];
}

/** Collects unrevealed GM-only text across the package, omitting only explicitly authorised fields. */
export function adventureJsonGmOnlyText(
  pkg: AdventureJsonV1,
  scope?: AdventureJsonRevelationScope,
): string[] {
  const out = new Set<string>();
  const revealedSceneIds = scope?.revealedReadAloudSceneIds;
  const sceneIds = new Set(pkg.scenes.map((scene) => scene.id));
  for (const secret of pkg.secrets) appendTextValues(out, secret.text);
  for (const clue of pkg.clues) appendTextValues(out, clue.reveals);
  for (const record of adventureJsonRecords(pkg)) {
    const fields = record as Record<string, unknown>;
    const fv = fields.fieldVisibility as Record<string, unknown> | undefined;
    const readAloudLockedByField = fv?.readAloud === "gm-only";
    const allowReadAloud =
      !readAloudLockedByField &&
      sceneIds.has(record.id) &&
      Boolean(revealedSceneIds?.has(record.id));
    if (record.visibility === "player-visible") {
      collectFieldVisibilityText(out, fields, allowReadAloud);
      continue;
    }
    collectGmRecordText(out, record, allowReadAloud);
  }
  const revealedEndingIds = scope?.revealedEndingIds;
  for (const ending of pkg.endings) {
    const skipFields = revealedEndingIds?.has(ending.id)
      ? new Set(["description"])
      : undefined;
    collectFieldVisibilityText(
      out,
      ending as Record<string, unknown>,
      false,
      skipFields,
    );
  }
  return [...out];
}

/** The rule retrieval uses to decide that a line of text names a hidden record ID. */
export function createAdventureJsonHiddenIdMatcher(
  hiddenIds: Iterable<string>,
): (text: string) => boolean {
  return createBoundaryMatcher([...hiddenIds].filter(isFreeTextMatchableId));
}
