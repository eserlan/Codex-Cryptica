/** @vitest-environment jsdom */
import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import {
  EntityIndexMaintainer,
  type TitleAndAliasIndexEntry,
} from "./entity-index-maintainer.svelte";
import type { LocalEntity } from "./types";

const entity = (id: string, patch: Partial<LocalEntity> = {}): LocalEntity =>
  ({
    id,
    type: "character",
    title: `Title ${id}`,
    labels: [],
    aliases: [],
    status: "active",
    content: "",
    connections: [],
    ...patch,
  }) as unknown as LocalEntity;

function setupReactiveIndex(initial: Record<string, LocalEntity>) {
  const index = new EntityIndexMaintainer();
  const counts = {
    all: 0,
    active: 0,
    graph: 0,
    titles: 0,
  };

  const dispose = $effect.root(() => {
    $effect(() => {
      void index.allEntities.length;
      counts.all += 1;
    });
    $effect(() => {
      void index.allActiveEntities.length;
      counts.active += 1;
    });
    $effect(() => {
      void index.graphEntities.length;
      counts.graph += 1;
    });
    $effect(() => {
      void index.titleAndAliasIndex.length;
      counts.titles += 1;
    });
  });

  flushSync();
  index.rebuildIndexes(initial);
  flushSync();

  return { index, counts, dispose };
}

describe("EntityIndexMaintainer $state.raw Svelte 5 reactivity", () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  it("notifies all four array subscribers on rebuildIndexes", () => {
    const { index, counts, dispose } = setupReactiveIndex({
      e1: entity("e1", { title: "Alpha", aliases: ["A"] }),
    });
    cleanup = dispose;

    expect(counts).toEqual({ all: 2, active: 2, graph: 2, titles: 2 });
    expect(index.allEntities).toHaveLength(1);
    expect(index.allActiveEntities).toHaveLength(1);
    expect(index.graphEntities).toHaveLength(1);
    expect(index.titleAndAliasIndex).toHaveLength(2);
  });

  it("notifies subscribers on incrementalAdd, incrementalUpdate, and incrementalDelete", () => {
    const base: Record<string, LocalEntity> = {
      e1: entity("e1", { title: "Alpha" }),
      e2: entity("e2", { title: "Beta" }),
    };
    const { index, counts, dispose } = setupReactiveIndex(base);
    cleanup = dispose;

    const resetCounts = () => {
      counts.all = 0;
      counts.active = 0;
      counts.graph = 0;
      counts.titles = 0;
    };

    // incrementalAdd
    resetCounts();
    const withAdded = {
      ...base,
      e3: entity("e3", { title: "Gamma", aliases: ["Gam"] }),
    };
    index.handleEntitiesUpdate(base, withAdded);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 1, graph: 1, titles: 1 });
    expect(index.allEntities).not.toBe(index.graphEntities);

    // incrementalUpdate (title change on active entity)
    resetCounts();
    const withUpdated = {
      ...withAdded,
      e1: { ...withAdded.e1, title: "Alpha Prime" },
    };
    index.handleEntitiesUpdate(withAdded, withUpdated);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 1, graph: 1, titles: 1 });

    // incrementalDelete (active entity)
    resetCounts();
    const afterDelete = { ...withUpdated };
    delete afterDelete.e2;
    index.handleEntitiesUpdate(withUpdated, afterDelete);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 1, graph: 1, titles: 1 });
  });

  it("notifies only affected subscribers on flushPendingPatches (active vs draft-only prose edits)", () => {
    const base: Record<string, LocalEntity> = {
      e1: entity("e1", { title: "Active One", status: "active" }),
      d1: entity("d1", { title: "Draft One", status: "draft" }),
    };
    const { index, counts, dispose } = setupReactiveIndex(base);
    cleanup = dispose;

    // Active prose edit: allEntities + allActiveEntities re-run; graphEntities + titleAndAliasIndex do not.
    counts.all = 0;
    counts.active = 0;
    counts.graph = 0;
    counts.titles = 0;

    const afterActiveProse = {
      ...base,
      e1: { ...base.e1, content: "updated active prose" },
    };
    index.handleEntitiesUpdate(base, afterActiveProse);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 1, graph: 0, titles: 0 });

    // Draft-only prose edit: only allEntities re-runs; allActiveEntities, graphEntities, and titleAndAliasIndex do not.
    counts.all = 0;
    counts.active = 0;
    counts.graph = 0;
    counts.titles = 0;

    const afterDraftProse = {
      ...afterActiveProse,
      d1: { ...afterActiveProse.d1, content: "updated draft prose" },
    };
    index.handleEntitiesUpdate(afterActiveProse, afterDraftProse);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 0, graph: 0, titles: 0 });
    expect(index.allEntities.find((e) => e.id === "d1")?.content).toBe(
      "updated draft prose",
    );
  });

  it("skips allActiveEntities subscriber on draft-only add/update/delete, and fires on draft-to-active", () => {
    const base: Record<string, LocalEntity> = {
      e1: entity("e1", { title: "Active One", status: "active" }),
      d1: entity("d1", { title: "Draft One", status: "draft" }),
    };
    const { index, counts, dispose } = setupReactiveIndex(base);
    cleanup = dispose;

    const resetCounts = () => {
      counts.all = 0;
      counts.active = 0;
      counts.graph = 0;
      counts.titles = 0;
    };

    // Draft add
    resetCounts();
    const withDraftAdd = {
      ...base,
      d2: entity("d2", { title: "Draft Two", status: "draft" }),
    };
    index.handleEntitiesUpdate(base, withDraftAdd);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 0, graph: 1, titles: 1 });

    // Draft-to-draft title update
    resetCounts();
    const withDraftRename = {
      ...withDraftAdd,
      d2: { ...withDraftAdd.d2, title: "Draft Two Renamed" },
    };
    index.handleEntitiesUpdate(withDraftAdd, withDraftRename);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 0, graph: 1, titles: 1 });

    // Draft-to-active promotion
    resetCounts();
    const withPromoted = {
      ...withDraftRename,
      d2: { ...withDraftRename.d2, status: "active" } as LocalEntity,
    };
    index.handleEntitiesUpdate(withDraftRename, withPromoted);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 1, graph: 1, titles: 1 });

    // Draft delete
    resetCounts();
    const afterDraftDelete = { ...withPromoted };
    delete afterDraftDelete.d1;
    index.handleEntitiesUpdate(withPromoted, afterDraftDelete);
    flushSync();
    expect(counts).toEqual({ all: 1, active: 0, graph: 1, titles: 1 });
  });

  it("does not notify $state.raw subscribers on accidental direct .push() mutation (negative)", () => {
    const { index, counts, dispose } = setupReactiveIndex({
      e1: entity("e1", { title: "Alpha" }),
    });
    cleanup = dispose;

    counts.all = 0;
    counts.active = 0;
    counts.graph = 0;
    counts.titles = 0;

    const extra = entity("extra", { title: "Direct Push" });
    index.allEntities.push(extra);
    index.allActiveEntities.push(extra);
    index.graphEntities.push(extra);
    index.titleAndAliasIndex.push({
      lowercaseText: "direct push",
      entityId: "extra",
      actualTitle: "Direct Push",
      isAlias: false,
      status: "active",
    } satisfies TitleAndAliasIndexEntry);

    flushSync();
    expect(counts).toEqual({ all: 0, active: 0, graph: 0, titles: 0 });
  });
});
