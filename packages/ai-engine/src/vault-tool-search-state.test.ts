import { describe, expect, it } from "vitest";
import { indexSingleDoc } from "./vault-tool-search-index";
import { getOrCreateIncrementalState } from "./vault-tool-search-state";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault search cache state", () => {
  it("reuses a stable owner across rebuilt arrays and normalises set membership order", () => {
    const vault = makeVault([makeEntity({})]);
    const deps = { vault, vaultCacheKey: {}, excludeIds: new Set(["b", "a"]) };
    const state = getOrCreateIncrementalState(vault.allEntities!, deps);
    expect(
      getOrCreateIncrementalState([...vault.allEntities!], {
        ...deps,
        excludeIds: new Set(["a", "b"]),
      }),
    ).toBe(state);
    expect(
      getOrCreateIncrementalState(vault.allEntities!, {
        ...deps,
        authorizedEntityIds: new Set(["revealed"]),
      }),
    ).not.toBe(state);
    expect(
      getOrCreateIncrementalState(vault.allEntities!, {
        ...deps,
        vault: { ...vault, activeVaultId: "other" },
      }),
    ).not.toBe(state);
  });

  it("caps content indexing, separates projection policies and evicts excess variants", () => {
    const vault = makeVault([]);
    const deps = { vault, vaultCacheKey: {} };
    const state = getOrCreateIncrementalState([], deps);
    expect(state.maxIndexChars).toBe(4000);
    expect(
      getOrCreateIncrementalState([], { ...deps, maxEntityContentChars: 9000 }),
    ).toBe(state);
    expect(
      getOrCreateIncrementalState([], { ...deps, maxEntityContentChars: -1 })
        .maxIndexChars,
    ).toBe(0);
    expect(
      getOrCreateIncrementalState([], {
        ...deps,
        vault: { ...vault, defaultVisibility: "hidden" },
      }),
    ).not.toBe(state);
    for (const cacheKey of ["one", "two", "three", "four"]) {
      getOrCreateIncrementalState([], {
        ...deps,
        temporalPolicy: { cacheKey, classifyEntity: () => null },
      });
    }
    expect(getOrCreateIncrementalState([], deps)).not.toBe(state);
  });

  it("removes postings and stale cursor work when the snapshot shrinks", () => {
    const first = makeEntity({ id: "first", content: "first" });
    const second = makeEntity({ id: "second", content: "second" });
    const deps = { vault: makeVault([first, second]) };
    const entities = deps.vault.allEntities!;
    const state = getOrCreateIncrementalState(entities, deps);
    indexSingleDoc(state, 0, first, deps);
    indexSingleDoc(state, 1, second, deps);
    Object.assign(state, {
      indexedCursor: 2,
      refreshCursor: 1,
      lastRevision: 3,
    });
    state.dirtySlots.add(1);
    entities.pop();
    expect(getOrCreateIncrementalState(entities, deps)).toBe(state);
    expect(state.docs).toHaveLength(1);
    expect(state.indexedCursor).toBe(1);
    expect(state.refreshCursor).toBe(0);
    expect(state.lastRevision).toBeUndefined();
    expect(state.dirtySlots.size).toBe(0);
    expect(state.idToSlot.has("second")).toBe(false);
    expect(state.includedCount).toBe(1);
  });
});
