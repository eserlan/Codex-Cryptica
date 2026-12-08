import { describe, expect, it, vi } from "vitest";
import {
  hydrateEntityContent,
  hydrateContextCandidates,
} from "./context-retrieval-hydration";

describe("retrieval hydration", () => {
  it("merges detached loaded content and lore without replacing other fields", async () => {
    const vault: any = {
      entities: { a: { title: "Alpha", content: "old", lore: "old lore" } },
      loadEntityContent: vi.fn().mockResolvedValue({
        content: "new",
        lore: "new lore",
        title: "ignored",
      }),
    };
    await hydrateEntityContent(vault, "a");
    expect(vault.entities.a).toEqual({
      title: "Alpha",
      content: "new",
      lore: "new lore",
    });
  });

  it("ignores missing, void and non-string loaded values and propagates read failures", async () => {
    const vault: any = {
      entities: { a: { content: "keep" } },
      loadEntityContent: vi.fn().mockResolvedValue(undefined),
    };
    await hydrateEntityContent(vault, "a");
    vault.loadEntityContent.mockResolvedValue({ content: 42 });
    await hydrateEntityContent(vault, "a");
    await hydrateEntityContent(vault, "missing");
    expect(vault.entities.a.content).toBe("keep");
    vault.loadEntityContent.mockRejectedValue(new Error("read failed"));
    await expect(hydrateEntityContent(vault, "a")).rejects.toThrow(
      "read failed",
    );
    await hydrateEntityContent({ entities: {} } as any, "a");
  });

  it("caps pins at twenty, deduplicates all sources and hydrates connections only for the top three hits", async () => {
    const pins = Array.from({ length: 22 }, (_, i) => `pin-${i}`);
    const vault: any = {
      entities: Object.fromEntries(
        [0, 1, 2, 3].map((i) => [
          `hit-${i}`,
          { connections: [{ target: `neighbor-${i}` }] },
        ]),
      ),
      loadEntityContent: vi.fn(),
    };
    const overflow = await hydrateContextCandidates(vault, {
      pinned: pins,
      activeId: "pin-0",
      explicitSubject: "subject",
      primaryEntityId: "subject",
      lastEntityId: "last",
      focusIds: ["focus"],
      relatedIds: ["related"],
      results: [0, 1, 2, 3].map((i) => ({ id: `hit-${i}`, score: 1 })),
    });
    expect(overflow).toEqual(new Set(["pin-20", "pin-21"]));
    expect(vault.loadEntityContent.mock.calls.flat()).toEqual([
      ...pins.slice(0, 20),
      "subject",
      "last",
      "focus",
      "related",
      "hit-0",
      "hit-1",
      "hit-2",
      "hit-3",
      "neighbor-0",
      "neighbor-1",
      "neighbor-2",
    ]);
  });
});
