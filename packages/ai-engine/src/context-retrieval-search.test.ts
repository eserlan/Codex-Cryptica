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
    const results = await searchVault("Silver Court", vault, search);
    expect(results.map((r) => ({ id: r.id, matchType: r.matchType }))).toEqual([
      { id: "title", matchType: "title" },
      { id: "alias", matchType: "aliases" },
      { id: "body", matchType: "content" },
    ]);
    expect(results[0].score).toBeGreaterThan(results[1].score);
    expect(results[1].score).toBeGreaterThan(results[2].score);
    expect(results[2].score).toBeGreaterThan(0);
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

  it('ranks "Kingdom of Rosintas" #1 in guest vaults on "Tell me of Rosintas" and ignores 2-char substring noise (#5648)', async () => {
    const search = { search: vi.fn() };
    const noisyTitles = [
      "Aranymez",
      "Elemental",
      "Emeavism",
      "Emeric",
      "Emese",
      "Experiment",
      "Foretellings",
    ];
    const entities: Record<string, any> = {};
    noisyTitles.forEach((title, i) => {
      entities[`noise-${i}`] = {
        id: `noise-${i}`,
        title,
        content: `Notes on ${title}.`,
      };
    });
    entities.rosintas = {
      id: "rosintas",
      title: "Kingdom of Rosintas",
      content: "A coastal realm.",
    };
    const vault: any = { isGuest: true, entities };

    const results = await searchVault("Tell me of Rosintas", vault, search, {
      limit: 8,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("rosintas");
    expect(results[0].matchType).toBe("title");

    // Filler-only query returns [] rather than substring noise
    expect(
      await searchVault("tell me of", vault, search, { limit: 8 }),
    ).toEqual([]);
  });

  it("ranks rare diacritic proper nouns above common words in guest vaults (#5648)", async () => {
    const search = { search: vi.fn() };
    const entities: Record<string, any> = {};
    for (let i = 0; i < 8; i++) {
      entities[`common-${i}`] = {
        id: `common-${i}`,
        title: `Chronicle ${i}`,
        content: "The old chronicle records many treaties.",
      };
    }
    entities.kiraly = {
      id: "kiraly",
      title: "Király Tamas VII",
      content: "Reigning monarch of Pagen.",
    };
    const vault: any = { isGuest: true, entities };

    const results = await searchVault("chronicle Kiraly", vault, search, {
      limit: 5,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("kiraly");
  });

  it("matches guest entities by labels, lore, and metadata and invalidates cache on vault change", async () => {
    const search = { search: vi.fn() };
    const vault: any = {
      isGuest: true,
      allEntities: [
        {
          id: "guild",
          title: "Merchant House",
          content: "Controls river trade.",
          labels: ["smugglers"],
          lore: "Secretly funds the Emberleaf insurgency.",
          metadata: { region: "Rosintas", ranks: ["wardens"] },
        },
      ],
    };

    expect(
      (await searchVault("smugglers", vault, search, { limit: 5 }))[0]?.id,
    ).toBe("guild");
    expect(
      (await searchVault("Emberleaf", vault, search, { limit: 5 }))[0]?.id,
    ).toBe("guild");
    expect(
      (await searchVault("Rosintas", vault, search, { limit: 5 }))[0]?.id,
    ).toBe("guild");

    // Replacing vault entities invalidates the cached guest index
    vault.allEntities = [
      ...vault.allEntities,
      {
        id: "new-city",
        title: "Aranymez",
        content: "Newly added settlement.",
      },
    ];
    expect(
      (await searchVault("Aranymez", vault, search, { limit: 5 }))[0]?.id,
    ).toBe("new-city");

    // Two-token prefix query matches while typing
    expect(
      (await searchVault("Merch Hou", vault, search, { limit: 5 }))[0]?.id,
    ).toBe("guild");
  });
});
