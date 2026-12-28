import { describe, expect, it, vi } from "vitest";
import type { SearchEntry } from "schema";
import { SearchEngine } from "../src";
import { removeDocuments } from "../src/batch-removal";

function entry(id: string, overrides: Partial<SearchEntry> = {}): SearchEntry {
  return {
    id,
    title: `Title ${id}`,
    aliases: "",
    keywords: "",
    content: "",
    type: "note",
    path: `${id}.md`,
    updatedAt: 0,
    ...overrides,
  };
}

const metadata = [
  entry("a", { title: "Crimson Duke", keywords: "villain" }),
  entry("b", { title: "Iron Tavern", aliases: "Rusty Mug" }),
  entry("c", { title: "Salt March", keywords: "region north" }),
  entry("untouched", { title: "Crimson March", keywords: "region" }),
];

const fullText = [
  entry("a", {
    title: "Crimson Duke",
    keywords: "villain plans a coup",
    content: "Rules the north from an iron throne.",
  }),
  entry("b", {
    title: "Iron Tavern",
    aliases: "Broken Mug",
    content: "Smugglers drink here.",
  }),
  entry("c", { title: "Salt March", content: "A cold road north." }),
];

async function loadedEngine(): Promise<SearchEngine> {
  const engine = new SearchEngine();
  engine.initIndex();
  await engine.addBatch(metadata);
  return engine;
}

function flexIndex(engine: SearchEngine): any {
  return (engine as any).index;
}

/** Every term's document ids by rank slot, without FlexSearch's empty slots. */
function postings(engine: SearchEngine): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [field, index] of flexIndex(engine).index) {
    for (const [term, slots] of index.map) {
      result[`${field}:${term}`] = Object.entries(slots).filter(
        ([, ids]) => (ids as string[]).length > 0,
      );
    }
  }
  return result;
}

describe("batch removal", () => {
  it("builds the same index as replacing documents one at a time", async () => {
    const batched = await loadedEngine();
    const oneByOne = await loadedEngine();

    await batched.addBatch(fullText);
    for (const doc of fullText) await oneByOne.add(doc);

    expect(postings(batched)).toEqual(postings(oneByOne));
    expect(batched.docCount).toBe(oneByOne.docCount);
    for (const query of ["north", "crimson", "iron", "mug", "march region"]) {
      expect(await batched.search(query)).toEqual(await oneByOne.search(query));
    }
  });

  it("does not use FlexSearch's per-document removal", async () => {
    const engine = await loadedEngine();
    const remove = vi.spyOn(flexIndex(engine), "remove");

    await engine.addBatch(fullText);

    expect(remove).not.toHaveBeenCalled();
    expect(await engine.search("smugglers")).toHaveLength(1);
  });

  it("also works on an index restored from storage", async () => {
    const restored = new SearchEngine();
    await restored.importIndexCompressed(
      await (await loadedEngine()).exportIndexCompressed(),
    );
    const remove = vi.spyOn(flexIndex(restored), "remove");

    await restored.addBatch(fullText);

    expect(remove).not.toHaveBeenCalled();
    expect(await restored.search("smugglers")).toHaveLength(1);
    expect(await restored.search("rusty")).toEqual([]);
  });

  it("forgets replaced text and leaves other documents alone", async () => {
    const engine = await loadedEngine();

    await engine.addBatch(fullText);

    expect(await engine.search("rusty")).toEqual([]);
    const region = await engine.search("region");
    expect(region.map((result) => result.id)).toEqual(["untouched"]);
  });

  it("keeps the last version of an id repeated in one batch", async () => {
    const engine = await loadedEngine();

    await engine.addBatch([
      entry("a", { content: "outdated" }),
      entry("b"),
      entry("a", { content: "current" }),
    ]);

    expect(await engine.search("outdated")).toEqual([]);
    expect(await engine.search("current")).toHaveLength(1);
    expect(engine.docCount).toBe(metadata.length);
  });

  it("falls back to FlexSearch when its internals are not as expected", async () => {
    const engine = await loadedEngine();
    const index = flexIndex(engine);
    for (const field of index.index.values()) field.fastupdate = undefined;
    const remove = vi.spyOn(index, "remove");

    await engine.addBatch(fullText);

    expect(remove).toHaveBeenCalled();
    for (const field of index.index.values()) field.fastupdate = false;
    expect(await engine.search("rusty")).toEqual([]);
    expect(await engine.search("smugglers")).toHaveLength(1);
  });

  it("removes nothing for unknown ids or an unknown structure", async () => {
    const engine = await loadedEngine();
    const before = postings(engine);

    expect(removeDocuments(flexIndex(engine), ["x", "y"])).toBe(false);
    expect(removeDocuments({}, ["a", "b"])).toBe(false);
    expect(removeDocuments(null, ["a", "b"])).toBe(false);
    expect(postings(engine)).toEqual(before);
  });
});
