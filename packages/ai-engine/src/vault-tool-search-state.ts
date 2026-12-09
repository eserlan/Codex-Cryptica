import type { Entity } from "schema";
import type { VaultToolDependencies } from "./vault-tool-contract";
import { hasAnyKey } from "./vault-tool-entities";
import {
  removeDocFromIndex,
  type IncrementalPlayerSearchState,
} from "./vault-tool-search-index";

export const DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE = 2_000;
const MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS = 4_000;
const MAX_PLAYER_PROJECTION_VARIANTS = 4;

const incrementalSearchCache = new WeakMap<
  object,
  IncrementalPlayerSearchState[]
>();

function serializeIdSet(ids: ReadonlySet<string> | undefined): string {
  if (!ids || ids.size === 0) return "";
  return [...ids].sort().join("\0");
}

function resolvePlayerSearchIndexCap(deps: VaultToolDependencies): number {
  const configured =
    deps.maxEntityContentChars ?? MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS;
  return Math.max(
    0,
    Math.min(configured, MAX_PLAYER_SEARCH_INDEX_ENTITY_CHARS),
  );
}

function getVaultSnapshotCacheKey(deps: VaultToolDependencies): object {
  if (deps.vaultCacheKey) {
    return deps.vaultCacheKey;
  }
  if (deps.vault.allEntities && deps.vault.allEntities.length > 0) {
    return deps.vault.allEntities;
  }
  if (hasAnyKey(deps.vault.entities)) {
    return deps.vault.entities;
  }
  return (
    deps.idHandles ??
    deps.vault.allEntities ??
    deps.vault.entities ??
    deps.vault
  );
}

function createIncrementalState(
  vaultId: string,
  rawCount: number,
  defaultVisibility: "visible" | "hidden",
  maxIndexChars: number,
  excludeKey: string,
  authorizedKey: string,
  temporalKey: string,
): IncrementalPlayerSearchState {
  return {
    vaultId,
    defaultVisibility,
    maxIndexChars,
    excludeKey,
    authorizedKey,
    temporalKey,
    rawCount,
    indexedCursor: 0,
    refreshCursor: 0,
    lastRevision: undefined,
    dirtySlots: new Set(),
    idToSlot: new Map(),
    includedCount: 0,
    totalContentTokens: 0,
    docs: [],
    postings: new Map(),
    titleAliasVocab: new Set(),
    df: new Map(),
  };
}

function syncIncrementalArrayLength(
  state: IncrementalPlayerSearchState,
  nextCount: number,
): void {
  if (state.rawCount === nextCount) return;
  if (nextCount < state.rawCount) {
    for (let slot = nextCount; slot < state.docs.length; slot += 1) {
      const removed = state.docs[slot];
      if (removed) removeDocFromIndex(state, removed);
    }
    state.docs.length = nextCount;
    state.indexedCursor = Math.min(state.indexedCursor, nextCount);
    state.refreshCursor =
      state.indexedCursor > 0 ? state.refreshCursor % state.indexedCursor : 0;
    for (const dirty of state.dirtySlots) {
      if (dirty >= nextCount) state.dirtySlots.delete(dirty);
    }
  }
  state.rawCount = nextCount;
  state.lastRevision = undefined;
}

export function getOrCreateIncrementalState(
  rawEntities: readonly Entity[],
  deps: VaultToolDependencies,
): IncrementalPlayerSearchState {
  const cacheKey = getVaultSnapshotCacheKey(deps);
  const vaultId = deps.vault.activeVaultId ?? "";
  const defaultVisibility = deps.vault.defaultVisibility ?? "visible";
  const maxIndexChars = resolvePlayerSearchIndexCap(deps);
  const excludeKey = serializeIdSet(deps.excludeIds);
  const authorizedKey = serializeIdSet(deps.authorizedEntityIds);
  const temporalKey = deps.temporalPolicy?.cacheKey ?? "";

  let variants = incrementalSearchCache.get(cacheKey);
  if (!variants) {
    variants = [];
    incrementalSearchCache.set(cacheKey, variants);
  }

  let state = variants.find(
    (entry) =>
      entry.vaultId === vaultId &&
      entry.defaultVisibility === defaultVisibility &&
      entry.maxIndexChars === maxIndexChars &&
      entry.excludeKey === excludeKey &&
      entry.authorizedKey === authorizedKey &&
      entry.temporalKey === temporalKey,
  );

  if (!state) {
    state = createIncrementalState(
      vaultId,
      rawEntities.length,
      defaultVisibility,
      maxIndexChars,
      excludeKey,
      authorizedKey,
      temporalKey,
    );
    variants.unshift(state);
    if (variants.length > MAX_PLAYER_PROJECTION_VARIANTS) {
      variants.length = MAX_PLAYER_PROJECTION_VARIANTS;
    }
    incrementalSearchCache.set(cacheKey, variants);
  } else {
    syncIncrementalArrayLength(state, rawEntities.length);
  }

  return state;
}
