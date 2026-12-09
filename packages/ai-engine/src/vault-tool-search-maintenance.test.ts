import { describe, expect, it, vi } from "vitest";
import { maintainIncrementalIndex } from "./vault-tool-search-maintenance";
import { getOrCreateIncrementalState } from "./vault-tool-search-state";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault search index maintenance", () => {
  it("stops backfill at its character budget and discards stale dirty slots", async () => {
    const entities = [makeEntity({ id: "one" }), makeEntity({ id: "two" })];
    const deps = { vault: makeVault(entities), maxSearchCharsToIndex: 1 };
    const state = getOrCreateIncrementalState(entities, deps);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(true);
    expect(state.indexedCursor).toBe(1);
    state.dirtySlots.add(-1);
    state.dirtySlots.add(99);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(false);
    expect(state.dirtySlots.size).toBe(0);
  });

  it("supports both event-loop and microtask yielding without an injected scheduler", async () => {
    const entities = Array.from({ length: 64 }, (_, id) =>
      makeEntity({ id: String(id) }),
    );
    const deps = { vault: makeVault(entities), maxSearchEntitiesToExamine: 64 };
    const state = getOrCreateIncrementalState(entities, deps);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(false);
    vi.stubGlobal("MessageChannel", undefined);
    try {
      state.refreshCursor = 0;
      expect(await maintainIncrementalIndex(state, entities, deps)).toBe(false);
      expect(state.refreshCursor).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("resumes bounded backfill and rotates the refresh cursor within the same work budget", async () => {
    const entities = ["one", "two", "three"].map((id) =>
      makeEntity({ id, title: id }),
    );
    const deps = { vault: makeVault(entities), maxSearchEntitiesToExamine: 1 };
    const state = getOrCreateIncrementalState(entities, deps);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(true);
    expect(state.indexedCursor).toBe(1);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(true);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(false);
    entities[0].title = "Changed";
    await maintainIncrementalIndex(state, entities, deps);
    expect(state.docs[0]?.stamp.title).toBe("Changed");
    expect(state.refreshCursor).toBe(1);
    await maintainIncrementalIndex(state, entities, deps);
    expect(state.refreshCursor).toBe(2);
  });

  it("applies dirty deltas before backfill and advances the revision only when all dirty work completes", async () => {
    const entities = ["one", "two"].map((id) => makeEntity({ id }));
    const deps = { vault: makeVault(entities) };
    const state = getOrCreateIncrementalState(entities, deps);
    await maintainIncrementalIndex(state, entities, deps);
    entities[0].content = "Changed first";
    entities[1].content = "Changed second";
    const resolveDirtyEntities = vi.fn(() => ({
      revision: 2,
      dirtyIds: new Set(["one", "two", "unknown"]),
    }));
    const changedDeps = {
      ...deps,
      maxSearchEntitiesToExamine: 1,
      resolveDirtyEntities,
    };
    await maintainIncrementalIndex(state, entities, changedDeps);
    expect(state.lastRevision).toBeUndefined();
    expect(state.dirtySlots).toEqual(new Set([1]));
    await maintainIncrementalIndex(state, entities, {
      ...changedDeps,
      resolveDirtyEntities: () => ({ revision: 2, unchanged: true }),
    });
    expect(state.lastRevision).toBe(2);
    expect(state.dirtySlots.size).toBe(0);
    expect(state.docs[1]?.stamp.contentLen).toBe("Changed second".length);
    const nextDelta = vi.fn(() => ({ revision: 2, unchanged: true }));
    await maintainIncrementalIndex(state, entities, {
      ...deps,
      resolveDirtyEntities: nextDelta,
    });
    expect(nextDelta).toHaveBeenCalledWith(2);
    state.dirtySlots.add(99);
    await maintainIncrementalIndex(state, entities, {
      ...deps,
      resolveDirtyEntities: () => ({ revision: 3, reset: true }),
    });
    expect(state.dirtySlots.size).toBe(0);
    expect(state.lastRevision).toBe(3);
  });

  it("yields in batches and aborts before indexing the next batch", async () => {
    const entities = Array.from({ length: 70 }, (_, id) =>
      makeEntity({ id: String(id) }),
    );
    const controller = new AbortController();
    const yieldBatch = vi.fn(async () => {
      controller.abort();
    });
    const deps = {
      vault: makeVault(entities),
      signal: controller.signal,
      yieldBatch,
    };
    const state = getOrCreateIncrementalState(entities, deps);
    await expect(
      maintainIncrementalIndex(state, entities, deps),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(yieldBatch).toHaveBeenCalledOnce();
    expect(state.indexedCursor).toBe(64);
  });

  it("counts tokenisation separately from examined slots and permits empty snapshots", async () => {
    const entities = [
      makeEntity({ visibility: "hidden" }),
      makeEntity({ id: "public" }),
      makeEntity({ id: "next" }),
    ];
    const deps = {
      vault: makeVault(entities),
      secrecyPolicy: "player-visible" as const,
      maxSearchEntitiesToTokenize: 1,
    };
    const state = getOrCreateIncrementalState(entities, deps);
    expect(await maintainIncrementalIndex(state, entities, deps)).toBe(true);
    expect(state.indexedCursor).toBe(2);
    const emptyDeps = { vault: makeVault([]) };
    expect(
      await maintainIncrementalIndex(
        getOrCreateIncrementalState([], emptyDeps),
        [],
        emptyDeps,
      ),
    ).toBe(false);
  });
});
