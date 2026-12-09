import { describe, expect, it, vi } from "vitest";
import { runSearchVault } from "./vault-tool-search";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault search execution", () => {
  it("filters and deduplicates search service IDs, retaining private excerpt provenance", async () => {
    const entity = makeEntity({
      id: "archive",
      content: "",
      lore: "Private clue",
    });
    const vault = makeVault([entity]);
    const searchService = {
      search: vi
        .fn()
        .mockResolvedValue([
          { id: "missing" },
          { id: "archive" },
          { id: "archive" },
        ]),
    };
    const result = await runSearchVault(
      { query: "clue", limit: 1 },
      { vault, searchService },
    );
    expect(searchService.search).toHaveBeenCalledWith("clue", {
      limit: 10,
      signal: undefined,
    });
    expect(result.entityIds).toEqual(["archive"]);
    expect(result.gmOnlyTexts).toEqual(["Private clue"]);
    expect(result.response.results).toEqual([
      {
        id: "archive",
        title: entity.title,
        type: entity.type,
        excerpt: "Private clue",
      },
    ]);
    expect(
      (
        await runSearchVault(
          { query: "clue" },
          { vault, searchService, excludeIds: new Set(["archive"]) },
        )
      ).entityIds,
    ).toEqual([]);
  });

  it("uses local player-safe indexing instead of the host search service and reports bounded backfill", async () => {
    const entities = [
      makeEntity({ id: "visible", title: "Archive" }),
      makeEntity({ id: "hidden", title: "Archive", visibility: "hidden" }),
    ];
    const vault = makeVault(entities, { isGuest: true });
    const searchService = { search: vi.fn() };
    const deps = { vault, searchService, maxSearchEntitiesToExamine: 1 };
    const first = await runSearchVault({ query: "Archive" }, deps);
    expect(first.entityIds).toEqual(["visible"]);
    expect(first.response).toMatchObject({
      truncated: true,
      indexedCount: 1,
      totalCount: 2,
    });
    expect(searchService.search).not.toHaveBeenCalled();
    const second = await runSearchVault({ query: "Archive" }, deps);
    expect(second.entityIds).toEqual(["visible"]);
    expect(second.response).not.toHaveProperty("truncated");
    expect((await runSearchVault({ query: "x" }, deps)).entityIds).toEqual([]);
    expect((await runSearchVault({ query: "the" }, deps)).entityIds).toEqual(
      [],
    );
  });

  it("honours cancellation before work and after an asynchronous service search", async () => {
    const vault = makeVault([]);
    await expect(
      runSearchVault({ query: "clue" }, { vault, signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    const controller = new AbortController();
    const searchService = {
      search: vi.fn(async () => {
        controller.abort();
        return [];
      }),
    };
    await expect(
      runSearchVault(
        { query: "clue" },
        { vault, signal: controller.signal, searchService },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
