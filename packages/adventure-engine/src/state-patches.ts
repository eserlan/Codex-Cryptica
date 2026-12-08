import { allocateId, type IdFactory } from "./reducer-ids";
import type {
  AdventureSession,
  CollectionPatch,
  CommitMetadata,
  HiddenStatePatch,
  HiddenStateProposalPatch,
  NewStateFact,
  Result,
  StateFact,
  VisibleStatePatch,
  VisibleStateProposalPatch,
} from "./types";

export type CanonicalAttributionMeta = Pick<
  CommitMetadata,
  | "packageRecordIds"
  | "packageVisibleRecordIds"
  | "packageNonSecretRecordIds"
  | "packageSceneIds"
  | "packageActorIds"
  | "packageRecordKinds"
>;

type VisibleFactBucket =
  | "location"
  | "situation"
  | "objectives"
  | "activeCharacters"
  | "knownFacts"
  | "relationships";

type VisibleCollectionBucket = Exclude<
  VisibleFactBucket,
  "location" | "situation"
>;

function materializeCollectionPatch<T extends { id: string }, TNew>(
  patch: { add: TNew[]; update: T[]; removeIds: string[] },
  ids: Set<string>,
  createId: IdFactory,
): Result<CollectionPatch<T>, string> {
  const add: T[] = [];
  for (const entry of patch.add) {
    const id = allocateId(ids, createId);
    if (!id) return { ok: false, errors: "id-allocation-failed" };
    add.push({ ...entry, id } as unknown as T);
  }
  return {
    ok: true,
    value: { add, update: patch.update, removeIds: patch.removeIds },
  };
}

function materializeOptionalFact(
  fact: NewStateFact | null | undefined,
  ids: Set<string>,
  createId: IdFactory,
): StateFact | null | undefined {
  if (fact === undefined || fact === null) return fact;
  const id = allocateId(ids, createId);
  return id ? { ...fact, id } : null;
}

export function materializeVisiblePatch(
  patch: VisibleStateProposalPatch,
  ids: Set<string>,
  createId: IdFactory,
): Result<VisibleStatePatch, string> {
  const location = materializeOptionalFact(patch.location, ids, createId);
  const situation = materializeOptionalFact(patch.situation, ids, createId);
  if ((patch.location && !location) || (patch.situation && !situation)) {
    return { ok: false, errors: "id-allocation-failed" };
  }
  const collections = materializeVisibleCollections(patch, ids, createId);
  if (!collections.ok) return collections;
  return { ok: true, value: { location, situation, ...collections.value } };
}

function materializeVisibleCollections(
  patch: VisibleStateProposalPatch,
  ids: Set<string>,
  createId: IdFactory,
): Result<Omit<VisibleStatePatch, "location" | "situation">, string> {
  const objectives = materializeCollectionPatch(
    patch.objectives,
    ids,
    createId,
  );
  const activeCharacters = materializeCollectionPatch(
    patch.activeCharacters,
    ids,
    createId,
  );
  const knownFacts = materializeCollectionPatch(
    patch.knownFacts,
    ids,
    createId,
  );
  const relationships = materializeCollectionPatch(
    patch.relationships,
    ids,
    createId,
  );
  if (!objectives.ok) return objectives;
  if (!activeCharacters.ok) return activeCharacters;
  if (!knownFacts.ok) return knownFacts;
  if (!relationships.ok) return relationships;
  return {
    ok: true,
    value: {
      objectives: objectives.value,
      activeCharacters: activeCharacters.value,
      knownFacts: knownFacts.value,
      relationships: relationships.value,
    },
  };
}

export function materializeHiddenPatch(
  patch: HiddenStateProposalPatch,
  ids: Set<string>,
  createId: IdFactory,
): Result<HiddenStatePatch, string> {
  const secrets = materializeCollectionPatch(patch.secrets, ids, createId);
  const gmThreads = materializeCollectionPatch(patch.gmThreads, ids, createId);
  if (!secrets.ok) return secrets;
  if (!gmThreads.ok) return gmThreads;
  return {
    ok: true,
    value: { secrets: secrets.value, gmThreads: gmThreads.value },
  };
}

function patchCollection<T extends { id: string }>(
  current: T[],
  patch: CollectionPatch<T>,
): Result<T[], string> {
  const ids = new Set(current.map((entry) => entry.id));
  const addIds = new Set<string>();
  for (const entry of patch.add) {
    if (ids.has(entry.id) || addIds.has(entry.id))
      return { ok: false, errors: `duplicate:${entry.id}` };
    addIds.add(entry.id);
  }
  for (const entry of patch.update) {
    if (!ids.has(entry.id) || patch.removeIds.includes(entry.id)) {
      return { ok: false, errors: `unknown-update:${entry.id}` };
    }
  }
  if (new Set(patch.removeIds).size !== patch.removeIds.length) {
    return { ok: false, errors: "duplicate-removal" };
  }
  const remove = new Set(patch.removeIds);
  return {
    ok: true,
    value: [
      ...current
        .filter((entry) => !remove.has(entry.id))
        .map(
          (entry) =>
            patch.update.find((updated) => updated.id === entry.id) ?? entry,
        ),
      ...patch.add,
    ],
  };
}

export function applyVisiblePatch(
  state: AdventureSession["visibleState"],
  patch: VisibleStatePatch,
): Result<AdventureSession["visibleState"], string> {
  const next = structuredClone(state);
  if (patch.location !== undefined) next.location = patch.location ?? undefined;
  if (patch.situation !== undefined)
    next.situation = patch.situation ?? undefined;
  return patchCollections(next, patch, [
    "objectives",
    "activeCharacters",
    "knownFacts",
    "relationships",
  ]);
}

export function applyHiddenPatch(
  state: AdventureSession["hiddenState"],
  patch: HiddenStatePatch,
): Result<AdventureSession["hiddenState"], string> {
  const next = structuredClone(state);
  return patchCollections(next, patch, ["secrets", "gmThreads"]);
}

function patchCollections<
  K extends string,
  T extends Record<K, { id: string }[]>,
>(
  current: T,
  patch: { [P in K]: CollectionPatch<T[P][number]> },
  keys: readonly K[],
): Result<T, string> {
  for (const key of keys) {
    const result = patchCollection(current[key], patch[key]);
    if (!result.ok) return result;
    current[key] = result.value as T[K];
  }
  return { ok: true, value: current };
}

/**
 * Drop the parts of a collection patch that cannot apply: an update to an entry
 * that is not there (or is removed in the same patch) and a repeated removal. Each
 * is a model slip that corrupts nothing, so the rest of the patch still applies.
 */
function sanitizeCollectionPatch<T extends { id: string }>(
  label: string,
  current: T[],
  patch: CollectionPatch<T>,
  dropped: string[],
): CollectionPatch<T> {
  const ids = new Set(current.map((entry) => entry.id));
  const removeIds = [...new Set(patch.removeIds)];
  if (removeIds.length !== patch.removeIds.length)
    dropped.push(`${label}: repeated removal`);
  const update = patch.update.filter((entry) => {
    const ok = ids.has(entry.id) && !removeIds.includes(entry.id);
    if (!ok) dropped.push(`${label}: update of unknown entry ${entry.id}`);
    return ok;
  });
  return { add: patch.add, update, removeIds };
}

export function sanitizeVisiblePatch(
  state: AdventureSession["visibleState"],
  patch: VisibleStatePatch,
  dropped: string[],
): VisibleStatePatch {
  return {
    ...patch,
    objectives: sanitizeCollectionPatch(
      "objectives",
      state.objectives,
      patch.objectives,
      dropped,
    ),
    activeCharacters: sanitizeCollectionPatch(
      "activeCharacters",
      state.activeCharacters,
      patch.activeCharacters,
      dropped,
    ),
    knownFacts: sanitizeCollectionPatch(
      "knownFacts",
      state.knownFacts,
      patch.knownFacts,
      dropped,
    ),
    relationships: sanitizeCollectionPatch(
      "relationships",
      state.relationships,
      patch.relationships,
      dropped,
    ),
  };
}

export function sanitizeHiddenPatch(
  state: AdventureSession["hiddenState"],
  patch: HiddenStatePatch,
  dropped: string[],
): HiddenStatePatch {
  return {
    secrets: sanitizeCollectionPatch(
      "secrets",
      state.secrets,
      patch.secrets,
      dropped,
    ),
    gmThreads: sanitizeCollectionPatch(
      "gmThreads",
      state.gmThreads,
      patch.gmThreads,
      dropped,
    ),
  };
}

function normalizeCanonicalTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function addNonEmptyIds(target: Set<string>, ids?: readonly string[]): void {
  if (!ids) return;
  for (const id of ids) {
    if (id) target.add(id);
  }
}

function collectValidSourceIds(
  session: AdventureSession,
  meta?: CanonicalAttributionMeta,
): Set<string> {
  const valid = new Set<string>();
  addNonEmptyIds(
    valid,
    session.sourceRecords.map((record) => record.recordId),
  );
  addNonEmptyIds(valid, meta?.packageRecordIds);
  addNonEmptyIds(valid, meta?.packageVisibleRecordIds);
  addNonEmptyIds(valid, meta?.packageNonSecretRecordIds);
  addNonEmptyIds(valid, meta?.packageSceneIds);
  addNonEmptyIds(valid, meta?.packageActorIds);
  if (meta?.packageRecordKinds) {
    addNonEmptyIds(valid, Object.keys(meta.packageRecordKinds));
  }
  if (
    session.sourcePackage ||
    meta?.packageRecordIds?.length ||
    meta?.packageVisibleRecordIds?.length ||
    meta?.packageNonSecretRecordIds?.length
  ) {
    valid.add("premise");
  }
  return valid;
}

function buildCanonicalTitleMap(
  session: AdventureSession,
): Map<string, string | null> {
  const map = new Map<string, string | null>();
  for (const record of session.sourceRecords) {
    const key = normalizeCanonicalTitle(record.displayName);
    if (!key) continue;
    const existing = map.get(key);
    if (existing === undefined) {
      map.set(key, record.recordId);
    } else if (existing !== record.recordId) {
      map.set(key, null);
    }
  }
  return map;
}

function resolveUniqueTitleRecordId(
  text: string,
  titleMap: Map<string, string | null>,
): string | undefined {
  const normalized = normalizeCanonicalTitle(text);
  if (!normalized) return undefined;
  const exact = titleMap.get(normalized);
  if (exact !== undefined) return exact ?? undefined;
  const prefixRaw = text.split(/:|—|\s+-\s+/)[0];
  const prefix = prefixRaw ? normalizeCanonicalTitle(prefixRaw) : "";
  if (!prefix || prefix === normalized) return undefined;
  const byPrefix = titleMap.get(prefix);
  return typeof byPrefix === "string" ? byPrefix : undefined;
}

function downgradeCanonicalFact<T extends StateFact>(
  bucket: VisibleFactBucket,
  fact: T,
  dropped: string[],
  session: AdventureSession,
  reason: "unattributed" | "conflicting" = "unattributed",
  matchedId?: string,
): T {
  dropped.push(`canonical: ${reason} ${bucket} downgraded to provisional`);
  const next = { ...fact, source: "provisional" } as T;
  delete next.sourceRecordId;
  if (next.personId) {
    const person = (session.people ?? []).find((p) => p.id === next.personId);
    if (
      !person ||
      (reason === "conflicting" &&
        matchedId &&
        person.sourceRecordId &&
        person.sourceRecordId !== matchedId)
    ) {
      delete next.personId;
    }
  }
  return next;
}

function sanitizeCanonicalFact<T extends StateFact>(
  bucket: VisibleFactBucket,
  fact: T,
  session: AdventureSession,
  validSourceIds: Set<string>,
  titleMap: Map<string, string | null>,
  dropped: string[],
): T {
  if (fact.source !== "canonical") return fact;
  const matchedId = resolveUniqueTitleRecordId(fact.text, titleMap);
  if (fact.sourceRecordId && validSourceIds.has(fact.sourceRecordId)) {
    if (matchedId && matchedId !== fact.sourceRecordId) {
      return downgradeCanonicalFact(
        bucket,
        fact,
        dropped,
        session,
        "conflicting",
        matchedId,
      );
    }
    return fact;
  }
  if (matchedId && validSourceIds.has(matchedId)) {
    return { ...fact, sourceRecordId: matchedId };
  }
  return downgradeCanonicalFact(bucket, fact, dropped, session, "unattributed");
}

function sanitizeCanonicalCollection<T extends StateFact>(
  bucket: VisibleCollectionBucket,
  existingItems: readonly T[],
  collection: CollectionPatch<T>,
  session: AdventureSession,
  validSourceIds: Set<string>,
  titleMap: Map<string, string | null>,
  dropped: string[],
): CollectionPatch<T> {
  const existingById = new Map(existingItems.map((item) => [item.id, item]));
  const add = collection.add.map((fact) =>
    sanitizeCanonicalFact(
      bucket,
      fact,
      session,
      validSourceIds,
      titleMap,
      dropped,
    ),
  );
  const update = collection.update.map((fact) => {
    const existing = existingById.get(fact.id);
    const preserved =
      existing?.source === "canonical" &&
      existing.sourceRecordId &&
      validSourceIds.has(existing.sourceRecordId)
        ? {
            ...fact,
            source: "canonical" as const,
            sourceRecordId: existing.sourceRecordId,
          }
        : fact;
    return sanitizeCanonicalFact(
      bucket,
      preserved,
      session,
      validSourceIds,
      titleMap,
      dropped,
    );
  });
  return { ...collection, add, update };
}

/**
 * Ensures `source: "canonical"` facts in a materialized visible patch reference
 * a valid canonical source ID, resolving unique title matches or downgrading
 * unattributed claims to `"provisional"` when the session has canonical sources.
 */
export function sanitizeCanonicalVisiblePatch(
  session: AdventureSession,
  patch: VisibleStatePatch,
  dropped: string[],
  meta?: CanonicalAttributionMeta,
): VisibleStatePatch {
  const validSourceIds = collectValidSourceIds(session, meta);
  if (validSourceIds.size === 0) return patch;
  const titleMap = buildCanonicalTitleMap(session);
  return {
    ...patch,
    ...(patch.location !== undefined
      ? {
          location: patch.location
            ? sanitizeCanonicalFact(
                "location",
                patch.location,
                session,
                validSourceIds,
                titleMap,
                dropped,
              )
            : patch.location,
        }
      : {}),
    ...(patch.situation !== undefined
      ? {
          situation: patch.situation
            ? sanitizeCanonicalFact(
                "situation",
                patch.situation,
                session,
                validSourceIds,
                titleMap,
                dropped,
              )
            : patch.situation,
        }
      : {}),
    objectives: sanitizeCanonicalCollection(
      "objectives",
      session.visibleState.objectives,
      patch.objectives,
      session,
      validSourceIds,
      titleMap,
      dropped,
    ),
    activeCharacters: sanitizeCanonicalCollection(
      "activeCharacters",
      session.visibleState.activeCharacters,
      patch.activeCharacters,
      session,
      validSourceIds,
      titleMap,
      dropped,
    ),
    knownFacts: sanitizeCanonicalCollection(
      "knownFacts",
      session.visibleState.knownFacts,
      patch.knownFacts,
      session,
      validSourceIds,
      titleMap,
      dropped,
    ),
    relationships: sanitizeCanonicalCollection(
      "relationships",
      session.visibleState.relationships,
      patch.relationships,
      session,
      validSourceIds,
      titleMap,
      dropped,
    ),
  };
}
