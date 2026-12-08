import { describe, expect, it, vi } from "vitest";
import {
  searchContextCandidates,
  searchVault,
} from "./context-retrieval-search";

describe("retrieval search", () => {
  it("scores guest title, alias and body hits without the host index", async () => {
    const search = { search: vi.fn() };
    const vault: any = {
      isGuest: true,
      entities: {
        title: { id: "title", title: "Silver", aliases: ["Court"] },
        alias: { id: "alias", aliases: ["Silver Court"] },
        body: { id: "body", content: "Silver Court" },
      },
    };
    expect(await searchVault("Silver Court", vault, search)).toEqual([
      { id: "title", score: 0.85, matchType: "title" },
      { id: "alias", score: 0.7, matchType: "aliases" },
      { id: "body", score: 0.3, matchType: "content" },
    ]);
    expect(await searchVault("a", vault, search)).toEqual([]);
    expect(
      await searchVault("Silver", vault, search, { limit: 1 }),
    ).toHaveLength(1);
    expect(search.search).not.toHaveBeenCalled();
  });

  it("retries empty host results with keywords and preserves draft options", async () => {
    const search = {
      search: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "a", score: 1 }]),
    };
    expect(
      await searchContextCandidates(
        "Who was the silver king?",
        {} as any,
        search,
      ),
    ).toEqual([{ id: "a", score: 1 }]);
    expect(search.search.mock.calls).toEqual([
      ["Who was the silver king?", { limit: 8, includeDrafts: true }],
      ["silver king", { limit: 8, includeDrafts: true }],
    ]);
  });

  it("filters hidden guest hits on both full-query and keyword searches", async () => {
    const vault: any = {
      isGuest: true,
      defaultVisibility: "visible",
      entities: {
        hidden: { id: "hidden", title: "Silver", labels: ["hidden"] },
      },
    };
    expect(
      await searchContextCandidates("Who was silver?", vault, {
        search: vi.fn(),
      }),
    ).toEqual([]);
    const search = { search: vi.fn().mockResolvedValue([]) };
    await searchContextCandidates("the and", {} as any, search);
    expect(search.search).toHaveBeenCalledTimes(1);
  });
});
