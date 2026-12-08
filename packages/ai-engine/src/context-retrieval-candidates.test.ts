import { describe, expect, it, vi } from "vitest";
import { retrieveContextCandidates } from "./context-retrieval-candidates";

describe("retrieval candidate preparation", () => {
  const vault = (): any => ({
    entities: {
      a: {
        id: "a",
        title: "Alpha",
        content: "A quiet village",
        connections: [],
      },
    },
    selectedEntityId: null,
    inboundConnections: {},
  });

  it("hydrates lore before evaluating lexical evidence", async () => {
    const current = vault();
    current.loadEntityContent = vi
      .fn()
      .mockResolvedValue({ lore: "The obsidian crown lies beneath the well." });
    const result = await retrieveContextCandidates({
      query: "Where is the obsidian crown?",
      vault: current,
      searchService: {
        search: vi.fn().mockResolvedValue([{ id: "a", score: 1 }]),
      },
    });
    expect(result.results).toEqual([{ id: "a", score: 1 }]);
    expect(result.primaryEntityId).toBe("a");
    expect(result.noRelevantMatch).toBe(false);
    expect(current.loadEntityContent).toHaveBeenCalledWith("a");
  });

  it("rejects unsupported suggested hits, clears primary focus and records the reason", async () => {
    const result = await retrieveContextCandidates({
      query: "Where is the obsidian crown?",
      vault: vault(),
      searchService: {
        search: vi.fn().mockResolvedValue([{ id: "a", score: 1 }]),
      },
    });
    expect(result.results).toEqual([]);
    expect(result.primaryEntityId).toBeUndefined();
    expect(result.noRelevantMatch).toBe(true);
    expect(result.diagnostics.candidates).toMatchObject([
      { id: "a", reason: "rejected-suggested" },
    ]);
  });

  it("retains explicit pins as anchors and drops carried focus for a newly named subject", async () => {
    const current = vault();
    current.entities.b = { id: "b", title: "Beta", content: "Beta body" };
    const searchService = { search: vi.fn().mockResolvedValue([]) };
    const pinned = await retrieveContextCandidates({
      query: "Where is the obsidian crown?",
      vault: current,
      searchService,
      options: { pinnedEntityIds: ["b"] },
    });
    expect(pinned.primaryEntityId).toBe("b");
    expect(pinned.noRelevantMatch).toBe(false);
    const named = await retrieveContextCandidates({
      query: "Alpha",
      vault: current,
      searchService,
      options: { focusEntityIds: ["b"] },
    });
    expect(named.primaryEntityId).toBe("a");
    expect(named.focusIds).toEqual([]);
  });

  it("marks specific empty searches but preserves chit-chat and ongoing conversations", async () => {
    const inputs = {
      vault: vault(),
      searchService: { search: vi.fn().mockResolvedValue([]) },
    };
    expect(
      (
        await retrieveContextCandidates({
          ...inputs,
          query: "Where is the obsidian crown?",
        })
      ).noRelevantMatch,
    ).toBe(true);
    expect(
      (await retrieveContextCandidates({ ...inputs, query: "hello" }))
        .noRelevantMatch,
    ).toBe(false);
    expect(
      (
        await retrieveContextCandidates({
          ...inputs,
          query: "Where is the obsidian crown?",
          lastEntityId: "a",
        })
      ).noRelevantMatch,
    ).toBe(false);
  });
});
